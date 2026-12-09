import { prisma, isUniqueViolation } from "../../shared/prisma";
import { generateEmbedding, cosineSimilarity, generateSkillGaps } from "../../shared/embeddings";
import { sendEmailInBackground } from "../../shared/email";
import { applicationStatusEmail } from "../../shared/emailTemplates";
import { badRequest, conflict, notFound } from "../../shared/errors";
import { jobEmbeddingText } from "../jobs/jobs.service";
import { finalizeExpiredForJob } from "../mcq/attempt.service";
import { summarizeAssessment } from "../mcq/summary";
import { logger } from "../../shared/logger";

type ApplicationStatus = "APPLIED" | "SHORTLISTED" | "REJECTED";

async function getRecruiterId(userId: string) {
  const recruiter = await prisma.recruiter.findUnique({ where: { userId }, select: { id: true } });
  if (!recruiter) throw notFound("Recruiter profile not found");
  return recruiter.id;
}

const notYourApplication = () => notFound("Application not found or doesn't belong to your job posting");

export async function applyToJob(userId: string, jobId: string, resumeId: string) {
  const candidate = await prisma.candidate.findUnique({ where: { userId } });
  if (!candidate) throw notFound("Candidate profile not found");

  const resume = await prisma.resume.findUnique({ where: { id: resumeId } });
  if (!resume || resume.candidateId !== candidate.id) {
    throw notFound("Resume not found or doesn't belong to you");
  }
  const resumeText = resume.parsedText?.trim();
  if (!resumeText) throw badRequest("No text could be read from this resume. Please upload a text-based PDF.");

  const job = await prisma.jobPosting.findUnique({ where: { id: jobId } });
  if (!job) throw notFound("Job not found");
  if (job.status !== "OPEN") throw conflict("This job is no longer accepting applications");

  const existing = await prisma.application.findUnique({
    where: { candidateId_jobId: { candidateId: candidate.id, jobId } },
  });
  if (existing) throw conflict("You've already applied to this job");

  let analysis: Analysis | null = null;
  try {
    analysis = await analyzeMatch(resume, resumeText, job);
  } catch (err) {
    // Don't turn the candidate away because Gemini is down or out of quota: save the application and
    // retry the analysis later (see retryPendingAnalyses)
    logger.warn("Match analysis failed; it will be retried", {
      jobId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  try {
    // Nested create: the application and its skill gaps are written atomically
    return await prisma.application.create({
      data: {
        candidateId: candidate.id,
        jobId,
        resumeId,
        matchScore: analysis?.matchScore ?? null,
        ...(analysis ? {} : { aiStatus: "PENDING" as const, aiAttempts: 1, aiRetryAt: retryTime(1) }),
        skillGaps: { create: (analysis?.gaps ?? []).map((g) => ({ missingSkill: g.skill, importance: g.importance })) },
      },
      select: {
        id: true,
        matchScore: true,
        aiStatus: true,
        status: true,
        skillGaps: { select: { missingSkill: true, importance: true } },
      },
    });
  } catch (err) {
    // Two simultaneous apply requests: the unique (candidateId, jobId) constraint rejects the second
    if (isUniqueViolation(err)) throw conflict("You've already applied to this job");
    throw err;
  }
}

type Analysis = { matchScore: number; gaps: { skill: string; importance: string }[] };
type JobForAnalysis = { id: string; title: string; description: string; embedding: number[] };

/** Match score and skill gaps for a resume against a job. Throws when Gemini can't be reached. */
async function analyzeMatch(
  resume: { id: string; embedding: number[] },
  resumeText: string,
  job: JobForAnalysis
): Promise<Analysis> {
  const embedResume = (stored: number[] | null) =>
    ensureEmbedding(stored, resumeText, (embedding) =>
      prisma.resume.update({ where: { id: resume.id }, data: { embedding } })
    );
  const embedJob = (stored: number[] | null) =>
    ensureEmbedding(stored, jobEmbeddingText(job), (embedding) =>
      prisma.jobPosting.update({ where: { id: job.id }, data: { embedding } })
    );

  let [resumeEmbedding, jobEmbedding, gaps] = await Promise.all([
    embedResume(resume.embedding),
    embedJob(job.embedding),
    generateSkillGaps(resumeText, job.description),
  ]);
  if (resumeEmbedding.length !== jobEmbedding.length) {
    // One was stored by an older embedding model with a different size: regenerate both with the current model
    [resumeEmbedding, jobEmbedding] = await Promise.all([embedResume(null), embedJob(null)]);
  }
  const similarity = cosineSimilarity(resumeEmbedding, jobEmbedding);
  return { matchScore: Math.round(Math.min(Math.max(similarity, 0), 1) * 100), gaps };
}

// Wait before each retry; after the last one the analysis is marked FAILED and the recruiter can retry by hand
const RETRY_DELAYS_MINUTES = [2, 15, 60, 6 * 60];
const RETRIES_PER_PAGE_LOAD = 3;

function retryTime(attempts: number): Date | null {
  const minutes = RETRY_DELAYS_MINUTES[attempts - 1];
  return minutes === undefined ? null : new Date(Date.now() + minutes * 60_000);
}

/** Runs one retry of a pending analysis. Safe to call from several requests at once: only one claims it. */
async function retryAnalysis(applicationId: string): Promise<void> {
  const now = new Date();
  const claimed = await prisma.application.updateMany({
    where: { id: applicationId, aiStatus: "PENDING", aiRetryAt: { lte: now } },
    data: { aiRetryAt: new Date(now.getTime() + 5 * 60_000) },
  });
  if (claimed.count === 0) return;

  const application = await prisma.application.findUniqueOrThrow({
    where: { id: applicationId },
    select: {
      aiAttempts: true,
      resume: { select: { id: true, embedding: true, parsedText: true } },
      jobPosting: { select: { id: true, title: true, description: true, embedding: true } },
    },
  });

  try {
    const { matchScore, gaps } = await analyzeMatch(
      application.resume,
      application.resume.parsedText ?? "",
      application.jobPosting
    );
    await prisma.application.update({
      where: { id: applicationId },
      data: {
        matchScore,
        aiStatus: "READY",
        aiRetryAt: null,
        skillGaps: { deleteMany: {}, create: gaps.map((g) => ({ missingSkill: g.skill, importance: g.importance })) },
      },
    });
  } catch (err) {
    const attempts = application.aiAttempts + 1;
    const next = retryTime(attempts);
    await prisma.application.update({
      where: { id: applicationId },
      data: { aiAttempts: attempts, aiStatus: next ? "PENDING" : "FAILED", aiRetryAt: next },
    });
    logger.warn("Match analysis retry failed", {
      applicationId,
      attempts,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/** Retries a few due analyses for a job. Called when its applicant list is opened, so no scheduler is needed. */
export async function retryPendingAnalyses(jobId: string): Promise<void> {
  const due = await prisma.application.findMany({
    where: { jobId, aiStatus: "PENDING", aiRetryAt: { lte: new Date() } },
    select: { id: true },
    take: RETRIES_PER_PAGE_LOAD,
  });
  for (const { id } of due) await retryAnalysis(id);
}

/** The recruiter's "Retry analysis" button, for an analysis that ran out of automatic retries. */
export async function retryAnalysisNow(userId: string, applicationId: string) {
  const recruiterId = await getRecruiterId(userId);
  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    select: { aiStatus: true, jobPosting: { select: { recruiterId: true } } },
  });
  if (!application || application.jobPosting.recruiterId !== recruiterId) throw notYourApplication();
  if (application.aiStatus === "READY") throw conflict("This application has already been analysed");

  await prisma.application.update({
    where: { id: applicationId },
    data: { aiStatus: "PENDING", aiAttempts: 0, aiRetryAt: new Date() },
  });
  await retryAnalysis(applicationId);
  return prisma.application.findUniqueOrThrow({
    where: { id: applicationId },
    select: { id: true, aiStatus: true, matchScore: true },
  });
}

/** Returns the stored embedding, first generating and saving it if it's missing (e.g. jobs posted before embeddings existed). */
async function ensureEmbedding(
  stored: number[] | null,
  text: string,
  save: (embedding: number[]) => Promise<unknown>
): Promise<number[]> {
  if (stored && stored.length > 0) return stored;
  const embedding = await generateEmbedding(text);
  await save(embedding);
  return embedding;
}

export async function listMyApplications(userId: string) {
  const candidate = await prisma.candidate.findUnique({ where: { userId } });
  if (!candidate) throw notFound("Candidate profile not found");

  return prisma.application.findMany({
    where: { candidateId: candidate.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      matchScore: true,
      aiStatus: true,
      createdAt: true,
      jobPosting: {
        select: {
          id: true,
          title: true,
          status: true,
          recruiter: { select: { companyName: true } },
          mcqTest: { select: { published: true } },
        },
      },
      skillGaps: { select: { missingSkill: true, importance: true } },
      interviewSession: {
        select: { id: true, status: true, report: { select: { summary: true, recommendation: true } } },
      },
      mcqAttempt: { select: { submittedAt: true } },
    },
  });
}

export async function listApplicantsForJob(userId: string, jobId: string) {
  const recruiterId = await getRecruiterId(userId);
  const job = await prisma.jobPosting.findUnique({
    where: { id: jobId },
    select: { id: true, title: true, status: true, recruiterId: true, mcqTest: { select: { passPercent: true } } },
  });
  if (!job || job.recruiterId !== recruiterId) {
    throw notFound("Job not found or doesn't belong to you");
  }

  await finalizeExpiredForJob(jobId);
  // In the background: the list shows "analysis pending" now and the score on a later visit
  retryPendingAnalyses(jobId).catch((err) =>
    logger.warn("Could not retry pending analyses", { jobId, error: err instanceof Error ? err.message : String(err) })
  );
  const applications = await prisma.application.findMany({
    where: { jobId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      matchScore: true,
      aiStatus: true,
      status: true,
      createdAt: true,
      candidate: { select: { fullName: true, user: { select: { email: true } } } },
      skillGaps: { select: { missingSkill: true, importance: true } },
      interviewSession: {
        select: {
          status: true,
          report: { select: { summary: true, recommendation: true } },
          proctoringEvents: { select: { eventType: true } },
          questions: { select: { answer: { select: { aiLikelihoodScore: true } } } },
        },
      },
      mcqAttempt: { select: { score: true, total: true, submittedAt: true } },
    },
  });

  return {
    job: { id: job.id, title: job.title, status: job.status },
    // Only what the page shows: name and contact email, never resume text, embeddings or internal IDs
    applicants: applications.map(({ candidate, mcqAttempt, ...application }) => ({
      ...application,
      candidate: { fullName: candidate.fullName, email: candidate.user.email },
      assessment: summarizeAssessment(job.mcqTest, mcqAttempt),
    })),
  };
}

/** Everything the recruiter's applicant page shows: contact details, transcript, scores and anti-cheat signals. */
export async function getApplicationForRecruiter(userId: string, applicationId: string) {
  const recruiterId = await getRecruiterId(userId);
  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    select: {
      id: true,
      status: true,
      matchScore: true,
      aiStatus: true,
      createdAt: true,
      jobPosting: { select: { id: true, title: true, status: true, recruiterId: true } },
      candidate: { select: { fullName: true, user: { select: { email: true } } } },
      resume: { select: { fileName: true } },
      skillGaps: { select: { missingSkill: true, importance: true } },
      interviewSession: {
        select: {
          status: true,
          startedAt: true,
          endedAt: true,
          report: { select: { summary: true, recommendation: true } },
          questions: {
            orderBy: { orderIndex: "asc" },
            select: {
              orderIndex: true,
              questionText: true,
              difficulty: true,
              isWarmUp: true,
              answer: {
                select: {
                  id: true,
                  answerText: true,
                  score: true,
                  feedback: true,
                  aiLikelihoodScore: true,
                  audioUrl: true,
                  rawTranscript: true,
                  voiceMetrics: true,
                  createdAt: true,
                },
              },
            },
          },
          proctoringEvents: { orderBy: { createdAt: "asc" }, select: { eventType: true, metadata: true, createdAt: true } },
        },
      },
    },
  });
  if (!application || application.jobPosting.recruiterId !== recruiterId) throw notYourApplication();

  const { jobPosting, candidate, resume, interviewSession, ...rest } = application;
  return {
    ...rest,
    job: { id: jobPosting.id, title: jobPosting.title, status: jobPosting.status },
    candidate: { fullName: candidate.fullName, email: candidate.user.email },
    resume: { fileName: resume.fileName ?? "resume.pdf" },
    interviewSession: interviewSession && {
      ...interviewSession,
      questions: interviewSession.questions.map(({ answer, ...question }) => ({
        ...question,
        // The stored recording path stays server-side; the page fetches audio through its own endpoint
        answer: answer && {
          id: answer.id,
          answerText: answer.answerText,
          score: answer.score,
          feedback: answer.feedback,
          aiLikelihoodScore: answer.aiLikelihoodScore,
          createdAt: answer.createdAt,
          isVoice: answer.audioUrl !== null,
          // What the recogniser heard, so the recruiter can compare it with what was submitted
          rawTranscript: answer.rawTranscript,
          voiceMetrics: answer.voiceMetrics,
        },
      })),
    },
  };
}

export async function getApplicantResumeFile(userId: string, applicationId: string) {
  const recruiterId = await getRecruiterId(userId);
  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    select: { jobPosting: { select: { recruiterId: true } }, resume: { select: { fileUrl: true, fileName: true } } },
  });
  if (!application || application.jobPosting.recruiterId !== recruiterId) throw notYourApplication();
  return { ref: application.resume.fileUrl, fileName: application.resume.fileName ?? "resume.pdf" };
}

export async function getAnswerAudio(userId: string, applicationId: string, answerId: string) {
  const recruiterId = await getRecruiterId(userId);
  const answer = await prisma.interviewAnswer.findUnique({
    where: { id: answerId },
    select: {
      audioUrl: true,
      audioMimeType: true,
      question: {
        select: {
          session: {
            select: { applicationId: true, application: { select: { jobPosting: { select: { recruiterId: true } } } } },
          },
        },
      },
    },
  });
  const session = answer?.question.session;
  if (
    !answer?.audioUrl ||
    !session ||
    session.applicationId !== applicationId ||
    session.application.jobPosting.recruiterId !== recruiterId
  ) {
    throw notFound("Recording not found");
  }
  return { ref: answer.audioUrl, contentType: answer.audioMimeType ?? "audio/webm" };
}

export async function updateApplicationStatus(userId: string, applicationId: string, status: ApplicationStatus) {
  const recruiterId = await getRecruiterId(userId);
  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    select: {
      status: true,
      jobPosting: { select: { recruiterId: true, title: true, recruiter: { select: { companyName: true } } } },
      candidate: { select: { fullName: true, user: { select: { email: true } } } },
    },
  });
  if (!application || application.jobPosting.recruiterId !== recruiterId) throw notYourApplication();

  const updated = await prisma.application.update({
    where: { id: applicationId },
    data: { status },
    select: { id: true, status: true },
  });

  // Tell the candidate about a decision, but not about being moved back to "applied"
  if (status !== application.status && status !== "APPLIED") {
    sendEmailInBackground(
      applicationStatusEmail({
        to: application.candidate.user.email,
        name: application.candidate.fullName,
        jobTitle: application.jobPosting.title,
        companyName: application.jobPosting.recruiter.companyName,
        status,
      })
    );
  }
  return updated;
}
