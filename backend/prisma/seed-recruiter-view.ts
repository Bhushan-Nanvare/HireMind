/**
 * Comprehensive seed data for recruiter testing:
 * - Multiple candidates with varying behavior (honest, minor violations, major cheating)
 * - Realistic proctoring events
 * - MCQ assessments with attempts showing different violation patterns
 * - Interview sessions with AI detection scores
 * 
 * Run with: npx tsx prisma/seed-recruiter-view.ts
 */
import bcrypt from "bcrypt";
import { PrismaClient } from "../generated/prisma";
import { fakeEmbedding } from "../src/shared/aiFake";
import { DEMO_QUESTIONS } from "./demoQuestions";

const prisma = new PrismaClient();
const PASSWORD = "demo123";

const RECRUITER = {
  email: "recruiter@hiremind.test",
  companyName: "TechCorp Solutions",
};

const CANDIDATES = [
  {
    email: "honest.dev@example.com",
    fullName: "Sarah Chen",
    resumeText: `Sarah Chen - Full Stack Developer
5 years experience with React, Node.js, PostgreSQL
Built e-commerce platforms and SaaS products
Strong problem-solving skills, clean code advocate
Skills: React, TypeScript, Node.js, PostgreSQL, AWS, Docker`,
    behavior: "honest" as const,
  },
  {
    email: "minor.violations@example.com",
    fullName: "John Martinez",
    resumeText: `John Martinez - Backend Engineer
3 years Python and Django experience
Worked on API development and microservices
Experience with Redis, Celery, PostgreSQL
Skills: Python, Django, FastAPI, PostgreSQL, Redis, Docker`,
    behavior: "minor" as const,
  },
  {
    email: "cheater.one@example.com",
    fullName: "Mike Thompson",
    resumeText: `Mike Thompson - Software Engineer
2 years experience in web development
Knowledge of JavaScript, React, Node.js
Worked on small projects and startups
Skills: JavaScript, React, Node.js, MongoDB`,
    behavior: "major_cheater" as const,
  },
  {
    email: "ai.user@example.com",
    fullName: "Emily Rodriguez",
    resumeText: `Emily Rodriguez - Frontend Developer
4 years React and Vue.js experience
UI/UX focused, responsive design expert
Built dashboards and admin panels
Skills: React, Vue.js, TypeScript, Tailwind CSS, Figma`,
    behavior: "ai_suspicious" as const,
  },
  {
    email: "camera.issues@example.com",
    fullName: "David Kim",
    resumeText: `David Kim - DevOps Engineer
6 years infrastructure and automation
Kubernetes, Terraform, AWS, GitLab CI/CD
Built deployment pipelines and monitoring systems
Skills: Kubernetes, Terraform, AWS, Python, Bash, Prometheus`,
    behavior: "technical_issues" as const,
  },
];

const JOB = {
  title: "Full Stack Developer",
  description: `We're looking for a Full Stack Developer to join our growing team.

Requirements:
- 3+ years experience with React and Node.js
- Strong understanding of REST APIs and databases
- Experience with cloud platforms (AWS/Azure/GCP)
- Good communication skills

Responsibilities:
- Build and maintain web applications
- Write clean, testable code
- Collaborate with designers and product managers
- Participate in code reviews

We offer competitive salary, remote work options, and great team culture.`,
};

async function main() {
  console.log("🌱 Starting comprehensive recruiter seed...\n");

  // Clean up existing data
  await prisma.user.deleteMany({
    where: {
      email: {
        in: [RECRUITER.email, ...CANDIDATES.map(c => c.email)],
      },
    },
  });

  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const verifiedAt = new Date();

  // Create recruiter
  console.log("👤 Creating recruiter account...");
  const recruiter = await prisma.recruiter.create({
    data: {
      companyName: RECRUITER.companyName,
      user: {
        create: {
          email: RECRUITER.email,
          passwordHash,
          role: "RECRUITER",
          emailVerifiedAt: verifiedAt,
        },
      },
    },
  });

  // Create job posting
  console.log("💼 Creating job posting...");
  const job = await prisma.jobPosting.create({
    data: {
      recruiterId: recruiter.id,
      title: JOB.title,
      description: JOB.description,
      status: "OPEN",
      embedding: fakeEmbedding(JOB.title + " " + JOB.description),
    },
  });

  // Create MCQ test
  console.log("📝 Creating MCQ assessment...");
  const mcqTest = await prisma.mcqTest.create({
    data: {
      jobId: job.id,
      title: "Full Stack Developer Assessment",
      durationMinutes: 30,
      questionCount: 10,
      passPercent: 70,
      published: true,
      requireCamera: true,
      tabSwitchLimit: 3,
      allowFullscreenExit: false,
      questions: {
        create: DEMO_QUESTIONS.map((q, idx) => ({ ...q, position: idx })),
      },
    },
  });

  // Create candidates and their applications
  console.log("\n👥 Creating candidates and test attempts...\n");

  for (const candidateData of CANDIDATES) {
    console.log(`  📌 ${candidateData.fullName} (${candidateData.behavior})...`);

    const candidate = await prisma.candidate.create({
      data: {
        fullName: candidateData.fullName,
        user: {
          create: {
            email: candidateData.email,
            passwordHash,
            role: "CANDIDATE",
            emailVerifiedAt: verifiedAt,
          },
        },
      },
    });

    const resume = await prisma.resume.create({
      data: {
        candidateId: candidate.id,
        fileUrl: `uploads/resumes/${candidate.id}.pdf`,
        fileName: `${candidateData.fullName} Resume.pdf`,
        parsedText: candidateData.resumeText,
        embedding: fakeEmbedding(candidateData.resumeText),
      },
    });

    const application = await prisma.application.create({
      data: {
        candidateId: candidate.id,
        jobId: job.id,
        resumeId: resume.id,
        matchScore: Math.floor(Math.random() * 30) + 60,
      },
    });

    // Create MCQ attempt based on behavior
    const startedAt = new Date(Date.now() - Math.floor(Math.random() * 7 * 24 * 60 * 60 * 1000));
    const durationMinutes = candidateData.behavior === "major_cheater" ? 8 : 18;
    const submittedAt = new Date(startedAt.getTime() + durationMinutes * 60 * 1000);
    const expiresAt = new Date(startedAt.getTime() + 30 * 60 * 1000);

    const attempt = await prisma.mcqAttempt.create({
      data: {
        applicationId: application.id,
        testId: mcqTest.id,
        startedAt,
        expiresAt,
        submittedAt,
      },
    });

    // Generate answers and events based on behavior
    await generateAttemptData(attempt.id, mcqTest.id, candidateData.behavior);
  }

  console.log("\n✅ Seed completed successfully!\n");
  console.log("📊 Summary:");
  console.log(`   Recruiter: ${RECRUITER.email}`);
  console.log(`   Password: ${PASSWORD}`);
  console.log(`   Job: ${JOB.title}`);
  console.log(`   Candidates: ${CANDIDATES.length}`);
  console.log(`   Assessment: ${mcqTest.title}`);
  console.log("\n🎯 Test scenarios:");
  console.log("   - Honest candidate (Sarah) - clean test, no violations");
  console.log("   - Minor violations (John) - 2 tab switches, 1 copy attempt");
  console.log("   - Major cheater (Mike) - multiple violations, left fullscreen, camera issues");
  console.log("   - AI suspicious (Emily) - answered too fast, uniform timing");
  console.log("   - Technical issues (David) - camera disconnected, reconnected");
}

async function generateAttemptData(attemptId: string, testId: string, behavior: string) {
  const questions = await prisma.mcqQuestion.findMany({
    where: { testId },
    orderBy: { position: "asc" },
  });

  switch (behavior) {
    case "honest":
      // Clean test, correct answers, reasonable timing
      for (let i = 0; i < questions.length; i++) {
        const q = questions[i]!;
        const correct = Math.random() > 0.2; // 80% correct
        await prisma.mcqAttemptQuestion.create({
          data: {
            attemptId,
            questionId: q.id,
            orderIndex: i,
            optionOrder: q.options.map((_, idx) => idx),
            selected: correct ? q.correct : [(q.correct[0]! + 1) % q.options.length],
            answeredAt: new Date(Date.now() - (questions.length - i) * 90 * 1000),
          },
        });
      }
      // Single minor event
      await prisma.mcqEvent.create({
        data: {
          attemptId,
          eventType: "WINDOW_BLUR",
          metadata: {},
        },
      });
      break;

    case "minor":
      // Some correct answers, minor violations
      for (let i = 0; i < questions.length; i++) {
        const q = questions[i]!;
        const correct = Math.random() > 0.4; // 60% correct
        await prisma.mcqAttemptQuestion.create({
          data: {
            attemptId,
            questionId: q.id,
            orderIndex: i,
            optionOrder: q.options.map((_, idx) => idx),
            selected: correct ? q.correct : [0],
            answeredAt: new Date(Date.now() - (questions.length - i) * 80 * 1000),
          },
        });
      }
      // Minor violations
      await prisma.mcqEvent.createMany({
        data: [
          { attemptId, eventType: "TAB_SWITCH", metadata: {} },
          { attemptId, eventType: "TAB_SWITCH", metadata: {} },
          { attemptId, eventType: "COPY_BLOCKED", metadata: {} },
          { attemptId, eventType: "WINDOW_BLUR", metadata: {} },
        ],
      });
      break;

    case "major_cheater":
      // High score but many violations
      for (let i = 0; i < questions.length; i++) {
        const q = questions[i]!;
        const correct = Math.random() > 0.1; // 90% correct (suspicious)
        await prisma.mcqAttemptQuestion.create({
          data: {
            attemptId,
            questionId: q.id,
            orderIndex: i,
            optionOrder: q.options.map((_, idx) => idx),
            selected: correct ? q.correct : [0],
            answeredAt: new Date(Date.now() - (questions.length - i) * 30 * 1000),
          },
        });
      }
      // Major violations
      await prisma.mcqEvent.createMany({
        data: [
          { attemptId, eventType: "TAB_SWITCH", metadata: {} },
          { attemptId, eventType: "TAB_SWITCH", metadata: {} },
          { attemptId, eventType: "TAB_SWITCH", metadata: {} },
          { attemptId, eventType: "FULLSCREEN_EXIT", metadata: {} },
          { attemptId, eventType: "FULLSCREEN_EXIT", metadata: {} },
          { attemptId, eventType: "CAMERA_LOST", metadata: {} },
          { attemptId, eventType: "MULTIPLE_FACES", metadata: { count: 2 } },
          { attemptId, eventType: "FACE_NOT_DETECTED", metadata: {} },
          { attemptId, eventType: "SOUND_DETECTED", metadata: { level: 85 } },
          { attemptId, eventType: "SOUND_DETECTED", metadata: { level: 92 } },
          { attemptId, eventType: "COPY_BLOCKED", metadata: {} },
          { attemptId, eventType: "PASTE_BLOCKED", metadata: {} },
          { attemptId, eventType: "RIGHT_CLICK", metadata: {} },
        ],
      });
      break;

    case "ai_suspicious":
      // Perfect score, suspiciously uniform timing
      for (let i = 0; i < questions.length; i++) {
        const q = questions[i]!;
        await prisma.mcqAttemptQuestion.create({
          data: {
            attemptId,
            questionId: q.id,
            orderIndex: i,
            optionOrder: q.options.map((_, idx) => idx),
            selected: q.correct,
            answeredAt: new Date(Date.now() - (questions.length - i) * 45 * 1000),
          },
        });
      }
      // Few events, but answered too fast pattern
      await prisma.mcqEvent.createMany({
        data: [
          { attemptId, eventType: "ANSWERED_TOO_FAST", metadata: { timeSpentSeconds: 12, questionNumber: 3 } },
          { attemptId, eventType: "ANSWERED_TOO_FAST", metadata: { timeSpentSeconds: 15, questionNumber: 7 } },
        ],
      });
      break;

    case "technical_issues":
      // Good answers, but legitimate technical issues
      for (let i = 0; i < questions.length; i++) {
        const q = questions[i]!;
        const correct = Math.random() > 0.3; // 70% correct
        await prisma.mcqAttemptQuestion.create({
          data: {
            attemptId,
            questionId: q.id,
            orderIndex: i,
            optionOrder: q.options.map((_, idx) => idx),
            selected: correct ? q.correct : [0],
            answeredAt: new Date(Date.now() - (questions.length - i) * 100 * 1000),
          },
        });
      }
      // Technical issues
      await prisma.mcqEvent.createMany({
        data: [
          { attemptId, eventType: "CAMERA_LOST", metadata: {} },
          { attemptId, eventType: "FACE_NOT_DETECTED", metadata: {} },
          { attemptId, eventType: "WINDOW_BLUR", metadata: {} },
        ],
      });
      break;
  }
}

main()
  .catch((e) => {
    console.error("❌ Seed failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
