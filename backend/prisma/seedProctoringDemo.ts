import type { $Enums, Prisma, PrismaClient } from "../generated/prisma";
import { fakeEmbedding } from "../src/shared/aiFake";
import { sameSet } from "../src/modules/mcq/grading";
import { DEMO_QUESTIONS } from "./demoQuestions";

// A second recruiter whose one job has five finished assessments, each with a different pattern of integrity
// signals, so the recruiter's result view can be explored without taking the test five times.

export const PROCTORING_RECRUITER_EMAIL = "proctoring-recruiter@hiremind.test";

const QUESTIONS_PER_ATTEMPT = 10;
const DURATION_MINUTES = 30;

type Profile = {
  slug: string;
  fullName: string;
  resume: string;
  matchScore: number;
  /** Which of the drawn questions are answered wrongly */
  wrong: number[];
  secondsPerAnswer: number;
  events: { type: $Enums.McqEventType; metadata?: Prisma.InputJsonValue }[];
};

const PROFILES: Profile[] = [
  {
    slug: "sarah",
    fullName: "Sarah Chen",
    resume: "Full stack developer, 5 years. React, TypeScript, Node.js, PostgreSQL, AWS, Docker.",
    matchScore: 84,
    wrong: [3, 7],
    secondsPerAnswer: 95,
    events: [{ type: "WINDOW_BLUR" }],
  },
  {
    slug: "john",
    fullName: "John Martinez",
    resume: "Backend engineer, 3 years. Python, Django, REST APIs, Redis, Celery, PostgreSQL.",
    matchScore: 67,
    wrong: [1, 4, 6, 9],
    secondsPerAnswer: 80,
    events: [{ type: "TAB_SWITCH" }, { type: "TAB_SWITCH" }, { type: "COPY_BLOCKED" }, { type: "WINDOW_BLUR" }],
  },
  {
    slug: "mike",
    fullName: "Mike Johnson",
    resume: "Full stack developer, 2 years. JavaScript, React, Express, MongoDB.",
    matchScore: 71,
    wrong: [5],
    secondsPerAnswer: 35,
    events: [
      { type: "TAB_SWITCH" },
      { type: "TAB_SWITCH" },
      { type: "TAB_SWITCH" },
      { type: "FULLSCREEN_EXIT" },
      { type: "MULTIPLE_FACES" },
      { type: "SOUND_DETECTED", metadata: { level: 88 } },
      { type: "PASTE_BLOCKED" },
      { type: "RIGHT_CLICK" },
    ],
  },
  {
    slug: "emily",
    fullName: "Emily Davis",
    resume: "Frontend developer, 4 years. React, Vue.js, TypeScript, Tailwind CSS, Figma.",
    matchScore: 76,
    wrong: [],
    secondsPerAnswer: 2,
    // Written the way finalizeAttempt records it
    events: [{ type: "ANSWERED_TOO_FAST", metadata: { medianSeconds: 2, answered: 10, percent: 100 } }],
  },
  {
    slug: "david",
    fullName: "David Kim",
    resume: "DevOps engineer, 6 years. Kubernetes, Terraform, AWS, GitLab CI/CD, Python, Prometheus.",
    matchScore: 63,
    wrong: [2, 8, 9],
    secondsPerAnswer: 110,
    events: [{ type: "CAMERA_LOST" }, { type: "RESUMED_AFTER_EXIT" }, { type: "FACE_NOT_DETECTED" }],
  },
];

const JOB = {
  title: "Full Stack Developer",
  description:
    "Build and maintain our web applications with React and Node.js. 3+ years with REST APIs and relational " +
    "databases, and some experience with a cloud platform (AWS, Azure or GCP).",
};

export async function seedProctoringDemo(prisma: PrismaClient, passwordHash: string): Promise<void> {
  const emails = [PROCTORING_RECRUITER_EMAIL, ...PROFILES.map((profile) => `${profile.slug}@hiremind.test`)];
  await prisma.user.deleteMany({ where: { email: { in: emails } } });
  const emailVerifiedAt = new Date();

  const recruiter = await prisma.recruiter.create({
    data: {
      companyName: "TechCorp Solutions",
      user: { create: { email: PROCTORING_RECRUITER_EMAIL, passwordHash, role: "RECRUITER", emailVerifiedAt } },
    },
  });
  const job = await prisma.jobPosting.create({
    data: { recruiterId: recruiter.id, ...JOB, embedding: fakeEmbedding(`${JOB.title}\n\n${JOB.description}`) },
  });
  const test = await prisma.mcqTest.create({
    data: {
      jobId: job.id,
      title: "Full Stack Developer Assessment",
      durationMinutes: DURATION_MINUTES,
      questionCount: QUESTIONS_PER_ATTEMPT,
      passPercent: 70,
      published: true,
      requireCamera: true,
      tabSwitchLimit: 0,
      questions: { create: DEMO_QUESTIONS.map((question, position) => ({ ...question, position })) },
    },
    include: { questions: { orderBy: { position: "asc" } } },
  });

  for (const [index, profile] of PROFILES.entries()) {
    const candidate = await prisma.candidate.create({
      data: {
        fullName: profile.fullName,
        user: { create: { email: `${profile.slug}@hiremind.test`, passwordHash, role: "CANDIDATE", emailVerifiedAt } },
      },
    });
    const resume = await prisma.resume.create({
      data: {
        candidateId: candidate.id,
        fileUrl: `uploads/resumes/demo-${profile.slug}`,
        fileName: `${profile.fullName} CV.pdf`,
        parsedText: profile.resume,
        embedding: fakeEmbedding(profile.resume),
      },
    });
    const application = await prisma.application.create({
      data: { candidateId: candidate.id, jobId: job.id, resumeId: resume.id, matchScore: profile.matchScore },
    });

    // Each candidate draws a different slice of the pool, answered in the order shown
    const drawn = Array.from({ length: QUESTIONS_PER_ATTEMPT }, (_, i) => test.questions[(index * 3 + i) % test.questions.length]!);
    const answers = drawn.map((question, i) => {
      const correct = question.correct;
      const wrongOption = (correct[0]! + 1) % question.options.length;
      return { question, selected: profile.wrong.includes(i) ? [wrongOption] : correct };
    });
    const startedAt = new Date(Date.now() - (index + 1) * 24 * 60 * 60 * 1000);
    const answeredAt = (i: number) => new Date(startedAt.getTime() + (i + 1) * profile.secondsPerAnswer * 1000);

    const attempt = await prisma.mcqAttempt.create({
      data: {
        applicationId: application.id,
        testId: test.id,
        startedAt,
        expiresAt: new Date(startedAt.getTime() + DURATION_MINUTES * 60_000),
        submittedAt: answeredAt(answers.length),
        score: answers.filter((answer) => sameSet(answer.selected, answer.question.correct)).length,
        total: answers.length,
        questions: {
          create: answers.map((answer, i) => ({
            questionId: answer.question.id,
            orderIndex: i,
            optionOrder: answer.question.options.map((_, option) => option),
            selected: answer.selected,
            answeredAt: answeredAt(i),
          })),
        },
      },
    });
    await prisma.mcqEvent.createMany({
      data: profile.events.map((event, i) => ({
        attemptId: attempt.id,
        eventType: event.type,
        ...(event.metadata ? { metadata: event.metadata } : {}),
        createdAt: new Date(startedAt.getTime() + (i + 1) * 60_000),
      })),
    });
  }
}
