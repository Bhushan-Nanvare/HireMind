/**
 * Demo data for local development: a recruiter with three jobs, a candidate with a resume, one finished
 * interview and one application waiting to start, plus a published assessment on two jobs with one finished
 * attempt. Embeddings and AI text are faked, so this uses no Gemini quota. Running it again replaces the demo
 * accounts.
 *
 *   npm run seed
 */
import bcrypt from "bcrypt";
import { PrismaClient } from "../generated/prisma";
import { splitIntoChunks } from "../src/shared/chunk";
import { fakeEmbedding } from "../src/shared/aiFake";
import { DEMO_QUESTIONS } from "./demoQuestions";
import { PROCTORING_RECRUITER_EMAIL, seedProctoringDemo } from "./seedProctoringDemo";

const prisma = new PrismaClient();

const PASSWORD = "demo-password-123";
const RECRUITER_EMAIL = "demo-recruiter@hiremind.test";
const CANDIDATE_EMAIL = "demo-candidate@hiremind.test";
const RESUME_TEXT = `Alex Rivera - Backend Developer
Summary: 4 years building REST APIs with Node.js, Express and TypeScript.
Experience: Payment and order services backed by PostgreSQL and Redis. Wrote integration tests with Jest.
Skills: JavaScript, TypeScript, Node.js, Express, PostgreSQL, Redis, Git, REST APIs
Education: B.Tech Computer Science`;

const INTERVIEW = [
  {
    question: "Tell me about a service you built with Node.js and PostgreSQL.",
    difficulty: "medium",
    answer: "I built an orders service in Express with a PostgreSQL store, using transactions for writes that had to stay consistent.",
    score: 7,
    feedback: "Concrete example with a clear reason for transactions.",
    aiLikelihoodScore: 18,
  },
  {
    question: "How would you find and fix a slow endpoint?",
    difficulty: "hard",
    answer: "Measure first: request timing logs, then EXPLAIN ANALYZE on the queries. Most of our problems were missing indexes and N+1 queries.",
    score: 8,
    feedback: "Good instinct to measure before changing anything.",
    aiLikelihoodScore: 24,
  },
  {
    question: "How do you decide what to cache, and how do you invalidate it?",
    difficulty: "hard",
    answer: "I cache reads that are expensive and tolerate being slightly stale, with a short TTL, and I invalidate on write for anything user-facing.",
    score: 6,
    feedback: "Reasonable rules, but no mention of measuring hit rates.",
    aiLikelihoodScore: 40,
  },
  {
    question: "What's your experience with Docker and Kubernetes?",
    difficulty: "medium",
    answer: "I have containerised Node services with Docker. Kubernetes I only know at a high level, from reading rather than running it.",
    score: 4,
    feedback: "Honest about the gap, but limited depth for an infrastructure-heavy role.",
    aiLikelihoodScore: 12,
  },
  {
    question: "How do you keep an API reliable when a dependency fails?",
    difficulty: "medium",
    answer: "Timeouts on every call, retries with backoff for idempotent work, and a fallback response so one slow dependency doesn't take the API down.",
    score: 7,
    feedback: "Covers the main patterns and why each one matters.",
    aiLikelihoodScore: 30,
  },
];

async function main() {
  if (process.env.NODE_ENV === "production" && !process.argv.includes("--force")) {
    console.error("Refusing to seed a production database. Pass --force if that's really what you want.");
    process.exit(1);
  }

  // Deleting the users cascades to their jobs, resumes, applications and interviews
  await prisma.user.deleteMany({ where: { email: { in: [RECRUITER_EMAIL, CANDIDATE_EMAIL] } } });

  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const verifiedAt = new Date();

  const recruiter = await prisma.recruiter.create({
    data: {
      companyName: "Northwind Labs",
      user: { create: { email: RECRUITER_EMAIL, passwordHash, role: "RECRUITER", emailVerifiedAt: verifiedAt } },
    },
  });

  const candidate = await prisma.candidate.create({
    data: {
      fullName: "Alex Rivera",
      user: { create: { email: CANDIDATE_EMAIL, passwordHash, role: "CANDIDATE", emailVerifiedAt: verifiedAt } },
    },
  });

  const jobEmbedding = (job: { title: string; description: string }) => fakeEmbedding([job.title, job.description].join(" "));

  const JOBS = [
    {
      title: "Senior Backend Engineer (Node.js)",
      description:
        "Build and run our order and payment services. You'll work with Node.js, TypeScript and PostgreSQL, deploy with Docker and Kubernetes, and own reliability for the services you ship. We're looking for 4+ years of backend experience, comfort with SQL performance work, and clear written communication.",
      status: "OPEN" as const,
    },
    {
      title: "Platform Engineer",
      description:
        "Own the cloud platform our product teams deploy to: Terraform, AWS, Kubernetes, and observability with Grafana and Prometheus. Go or Node.js experience both welcome.",
      status: "OPEN" as const,
    },
    {
      title: "Frontend Engineer (React)",
      description: "Closed for now: we filled this role. Kept here to show how closed postings look.",
      status: "CLOSED" as const,
    },
    {
      title: "Full Stack Developer (MERN)",
      description:
        "Join our product team to build end-to-end features. You'll work with React, Node.js, Express, and MongoDB. We need someone who can design APIs, build responsive UIs, and optimize database queries. 3+ years of full-stack experience required.",
      status: "OPEN" as const,
    },
    {
      title: "DevOps Engineer",
      description:
        "Automate our infrastructure and deployment pipelines. Experience with CI/CD tools (Jenkins, GitLab CI, GitHub Actions), containerization (Docker, Kubernetes), and cloud platforms (AWS/Azure/GCP) required. Terraform and Ansible experience is a plus.",
      status: "OPEN" as const,
    },
    {
      title: "Data Engineer",
      description:
        "Build and maintain our data pipeline infrastructure. Work with Apache Spark, Airflow, Kafka, and Snowflake. Design ETL processes and optimize data storage. 4+ years of experience with big data technologies required.",
      status: "OPEN" as const,
    },
    {
      title: "Machine Learning Engineer",
      description:
        "Deploy ML models to production. Experience with PyTorch/TensorFlow, Python, Docker, and cloud ML services (AWS SageMaker, GCP Vertex AI). Build scalable inference pipelines and monitor model performance. 3+ years of ML engineering experience.",
      status: "OPEN" as const,
    },
    {
      title: "Mobile Developer (React Native)",
      description:
        "Build cross-platform mobile apps with React Native. Experience with iOS and Android native modules, app store deployments, and mobile UI/UX best practices. TypeScript and Redux knowledge required. 3+ years mobile development experience.",
      status: "OPEN" as const,
    },
    {
      title: "QA Automation Engineer",
      description:
        "Design and implement automated testing frameworks. Experience with Selenium, Cypress, Jest, and API testing tools. Write integration and E2E tests. Work closely with developers to ensure code quality. 2+ years of QA automation experience.",
      status: "OPEN" as const,
    },
    {
      title: "UI/UX Designer",
      description:
        "Design user-centered interfaces for web and mobile apps. Proficiency in Figma, Adobe XD, and prototyping tools. Conduct user research, create wireframes, and collaborate with developers. 3+ years of UI/UX design experience with a strong portfolio.",
      status: "OPEN" as const,
    },
    {
      title: "Product Manager",
      description:
        "Define product roadmap and prioritize features. Work with engineering, design, and stakeholders to deliver user value. Experience with agile methodologies, analytics tools, and user research. 4+ years of product management experience in tech.",
      status: "OPEN" as const,
    },
    {
      title: "Security Engineer",
      description:
        "Secure our infrastructure and applications. Conduct security audits, penetration testing, and vulnerability assessments. Experience with OWASP, encryption, authentication systems, and cloud security best practices. 3+ years of security engineering experience.",
      status: "OPEN" as const,
    },
    {
      title: "Blockchain Developer",
      description:
        "Build decentralized applications on Ethereum/Solana. Experience with Solidity, Web3.js, smart contract development, and security auditing. Understanding of DeFi protocols and NFT standards. 2+ years of blockchain development experience.",
      status: "OPEN" as const,
    },
  ];

  const createdJobs: { id: string }[] = [];
  for (const job of JOBS) {
    const created = await prisma.jobPosting.create({
      data: { 
        recruiterId: recruiter.id, 
        title: job.title,
        description: job.description,
        status: job.status,
        embedding: jobEmbedding({ title: job.title, description: job.description }),
      },
    });
    createdJobs.push(created);
  }
  const jobAt = (index: number) => {
    const job = createdJobs[index];
    if (!job) throw new Error(`Seed job ${index} is missing`);
    return job;
  };

  const backendJob = jobAt(0);
  const platformJob = jobAt(1);

  const resume = await prisma.resume.create({
    data: {
      candidateId: candidate.id,
      // No real file: opening it returns "This file is no longer available", which is the expected behaviour
      fileUrl: "uploads/resumes/demo-seed-resume",
      fileName: "Alex Rivera CV.pdf",
      parsedText: RESUME_TEXT,
      embedding: fakeEmbedding(RESUME_TEXT),
    },
  });
  for (const [index, text] of splitIntoChunks(RESUME_TEXT).entries()) {
    await prisma.$executeRaw`
      INSERT INTO "ResumeChunk" ("id", "resumeId", "text", "orderIndex", "embedding")
      VALUES (gen_random_uuid(), ${resume.id}, ${text}, ${index}, ${JSON.stringify(fakeEmbedding(text))}::vector)
    `;
  }

  // Application 1: interview finished, with a report and a couple of integrity signals
  const finished = await prisma.application.create({
    data: {
      candidateId: candidate.id,
      jobId: backendJob.id,
      resumeId: resume.id,
      matchScore: 74,
      status: "SHORTLISTED",
      skillGaps: {
        create: [
          { missingSkill: "Kubernetes", importance: "high" },
          { missingSkill: "AWS (ECS, Lambda)", importance: "medium" },
          { missingSkill: "Prometheus monitoring", importance: "low" },
        ],
      },
    },
  });

  const startedAt = new Date(Date.now() - 45 * 60 * 1000);
  await prisma.interviewSession.create({
    data: {
      applicationId: finished.id,
      status: "COMPLETED",
      startedAt,
      endedAt: new Date(startedAt.getTime() + 18 * 60 * 1000),
      questions: {
        create: INTERVIEW.map((step, index) => ({
          questionText: step.question,
          difficulty: step.difficulty,
          orderIndex: index + 1,
          answer: {
            create: {
              answerText: step.answer,
              score: step.score,
              feedback: step.feedback,
              aiLikelihoodScore: step.aiLikelihoodScore,
            },
          },
        })),
      },
      proctoringEvents: {
        create: [
          { eventType: "TAB_SWITCH" },
          { eventType: "PASTE_BLOCKED_IN_ANSWER" },
          { eventType: "SUSPICIOUS_TYPING_SPEED", metadata: { charsPerSecond: 19.4, answerLength: 142, timeTakenSeconds: 7.3 } },
        ],
      },
      report: {
        create: {
          summary:
            "Solid mid-to-senior backend engineer: strong on Node.js, SQL performance and reliability patterns, with concrete examples. Infrastructure depth is thinner, and Kubernetes is self-taught rather than operated.",
          recommendation: "Recommend — strong backend fundamentals, but confirm the infrastructure gap in a follow-up.",
        },
      },
    },
  });

  // Application 2: applied, interview not started yet
  await prisma.application.create({
    data: {
      candidateId: candidate.id,
      jobId: platformJob.id,
      resumeId: resume.id,
      matchScore: 52,
      skillGaps: {
        create: [
          { missingSkill: "Terraform", importance: "high" },
          { missingSkill: "Go", importance: "medium" },
        ],
      },
    },
  });

  const publishAssessment = (jobId: string) =>
    prisma.mcqTest.create({
      data: {
        jobId,
        title: "Backend fundamentals",
        durationMinutes: 20,
        questionCount: 10,
        passPercent: 60,
        published: true,
        questions: { create: DEMO_QUESTIONS.map((question, position) => ({ ...question, position })) },
      },
      include: { questions: { orderBy: { position: "asc" } } },
    });

  // Backend job: finished attempt, so the recruiter has a result to review
  const backendTest = await publishAssessment(backendJob.id);
  const submittedAt = new Date(Date.now() - 40 * 60 * 1000);
  const attemptStart = new Date(submittedAt.getTime() - 14 * 60 * 1000);
  const missed = new Set([2, 5, 8]);
  await prisma.mcqAttempt.create({
    data: {
      testId: backendTest.id,
      applicationId: finished.id,
      startedAt: attemptStart,
      expiresAt: new Date(attemptStart.getTime() + 20 * 60 * 1000),
      submittedAt,
      score: 10 - missed.size,
      total: 10,
      questions: {
        create: backendTest.questions.filter((_, position) => position % 3 === 0).map((question, index) => ({
          questionId: question.id,
          orderIndex: index,
          optionOrder: question.options.map((_, option) => option),
          selected: missed.has(index)
            ? [question.options.findIndex((_, option) => !question.correct.includes(option))]
            : question.correct,
          answeredAt: new Date(attemptStart.getTime() + (index + 1) * 80_000),
        })),
      },
      events: {
        create: [
          { eventType: "TAB_SWITCH", createdAt: new Date(attemptStart.getTime() + 5 * 60 * 1000) },
          { eventType: "TAB_SWITCH", createdAt: new Date(attemptStart.getTime() + 9 * 60 * 1000) },
        ],
      },
    },
  });

  // Platform job: nothing taken yet, so the candidate can sit it live
  await publishAssessment(platformJob.id);

  // Create MCQ assessments for multiple jobs so candidates can test them
  console.log("Creating MCQ assessments with questions...");
  
  // Full Stack Developer job assessment
  const fullStackJob = jobAt(3); // Full Stack Developer (MERN)
  await createMCQAssessment(fullStackJob.id, "Full Stack Development Test", [
    {
      text: "Which HTTP method is idempotent and safe?",
      options: ["GET", "POST", "PUT", "DELETE"],
      correct: [0],
      topic: "HTTP"
    },
    {
      text: "In React, which hooks can be used for side effects?",
      options: ["useState", "useEffect", "useContext", "useMemo"],
      correct: [1],
      topic: "React"
    },
    {
      text: "What does CORS stand for?",
      options: ["Cross-Origin Resource Sharing", "Client-Origin Resource System", "Cross-Object Resource Sharing", "Common Origin Resource Security"],
      correct: [0],
      topic: "Web Security"
    },
    {
      text: "Which of these are valid MongoDB query operators? (Select all that apply)",
      options: ["$gt", "$like", "$in", "$exists", "$match"],
      correct: [0, 2, 3],
      topic: "MongoDB"
    },
    {
      text: "What is the purpose of Express middleware?",
      options: ["To handle database connections", "To process requests before reaching route handlers", "To compile JavaScript", "To manage frontend routing"],
      correct: [1],
      topic: "Express"
    },
    {
      text: "Which of the following are JavaScript array methods? (Select all that apply)",
      options: ["map", "filter", "slice", "split"],
      correct: [0, 1, 2],
      topic: "JavaScript"
    },
    {
      text: "What does JWT stand for?",
      options: ["Java Web Token", "JSON Web Token", "JavaScript Web Tool", "Joint Web Token"],
      correct: [1],
      topic: "Authentication"
    },
    {
      text: "In Node.js, which module is used for file system operations?",
      options: ["http", "fs", "path", "os"],
      correct: [1],
      topic: "Node.js"
    },
    {
      text: "Which CSS property is used for flexbox?",
      options: ["display: flex", "flex-box: true", "layout: flex", "position: flex"],
      correct: [0],
      topic: "CSS"
    },
    {
      text: "What is the default port for MongoDB?",
      options: ["3000", "5432", "27017", "8080"],
      correct: [2],
      topic: "MongoDB"
    }
  ]);

  // DevOps Engineer assessment
  const devOpsJob = jobAt(4); // DevOps Engineer
  await createMCQAssessment(devOpsJob.id, "DevOps Skills Assessment", [
    {
      text: "What is the purpose of Docker?",
      options: ["Version control", "Containerization", "Database management", "Frontend framework"],
      correct: [1],
      topic: "Docker"
    },
    {
      text: "Which of these are CI/CD tools? (Select all that apply)",
      options: ["Jenkins", "GitHub Actions", "MongoDB", "GitLab CI"],
      correct: [0, 1, 3],
      topic: "CI/CD"
    },
    {
      text: "What does Infrastructure as Code (IaC) mean?",
      options: ["Writing code in infrastructure", "Managing infrastructure through code", "Coding on remote servers", "Building data centers"],
      correct: [1],
      topic: "IaC"
    },
    {
      text: "Which AWS service is used for object storage?",
      options: ["EC2", "S3", "RDS", "Lambda"],
      correct: [1],
      topic: "AWS"
    },
    {
      text: "What is Kubernetes used for?",
      options: ["Container orchestration", "Database management", "Version control", "Code compilation"],
      correct: [0],
      topic: "Kubernetes"
    },
    {
      text: "Which command is used to build a Docker image?",
      options: ["docker run", "docker build", "docker create", "docker make"],
      correct: [1],
      topic: "Docker"
    },
    {
      text: "What is the purpose of Terraform?",
      options: ["Testing framework", "Infrastructure provisioning", "Container runtime", "Monitoring tool"],
      correct: [1],
      topic: "Terraform"
    },
    {
      text: "Which of these are monitoring tools? (Select all that apply)",
      options: ["Prometheus", "Grafana", "Ansible", "Nagios"],
      correct: [0, 1, 3],
      topic: "Monitoring"
    },
    {
      text: "What does SSH stand for?",
      options: ["Secure Shell", "System Shell Handler", "Server Shell Host", "Secure System Host"],
      correct: [0],
      topic: "Security"
    },
    {
      text: "Which tool is used for configuration management?",
      options: ["Git", "Ansible", "Docker", "npm"],
      correct: [1],
      topic: "Configuration Management"
    }
  ]);

  // Data Engineer assessment
  const dataJob = jobAt(5); // Data Engineer
  await createMCQAssessment(dataJob.id, "Data Engineering Fundamentals", [
    {
      text: "What is Apache Spark primarily used for?",
      options: ["Web serving", "Big data processing", "Database storage", "Frontend rendering"],
      correct: [1],
      topic: "Spark"
    },
    {
      text: "Which of these are data warehouse solutions? (Select all that apply)",
      options: ["Snowflake", "Redis", "BigQuery", "Redshift"],
      correct: [0, 2, 3],
      topic: "Data Warehousing"
    },
    {
      text: "What does ETL stand for?",
      options: ["Extract, Transform, Load", "Execute, Test, Launch", "Encode, Transfer, Link", "Export, Track, Log"],
      correct: [0],
      topic: "ETL"
    },
    {
      text: "What is Apache Kafka used for?",
      options: ["Data streaming", "Web hosting", "Machine learning", "File storage"],
      correct: [0],
      topic: "Kafka"
    },
    {
      text: "Which SQL clause is used to filter groups?",
      options: ["WHERE", "HAVING", "GROUP BY", "FILTER"],
      correct: [1],
      topic: "SQL"
    },
    {
      text: "What is a data lake?",
      options: ["A database", "A storage repository for raw data", "A visualization tool", "A query language"],
      correct: [1],
      topic: "Data Architecture"
    },
    {
      text: "Which of these are columnar databases? (Select all that apply)",
      options: ["MySQL", "Cassandra", "Parquet", "MongoDB"],
      correct: [1, 2],
      topic: "Databases"
    },
    {
      text: "What is Apache Airflow used for?",
      options: ["Data visualization", "Workflow orchestration", "Machine learning", "Database querying"],
      correct: [1],
      topic: "Airflow"
    },
    {
      text: "What is the purpose of data partitioning?",
      options: ["Security", "Performance optimization", "Backup", "Encryption"],
      correct: [1],
      topic: "Data Optimization"
    },
    {
      text: "Which format is optimized for analytical queries?",
      options: ["JSON", "CSV", "Parquet", "XML"],
      correct: [2],
      topic: "Data Formats"
    }
  ]);

  async function createMCQAssessment(jobId: string, title: string, questions: Array<{text: string, options: string[], correct: number[], topic?: string}>) {
    const test = await prisma.mcqTest.create({
      data: {
        jobId,
        title,
        durationMinutes: 20,
        questionCount: Math.min(questions.length, 10),
        passPercent: 60,
        published: true,
        showResult: true,
        requireCamera: true,
        tabSwitchLimit: 3,
        allowFullscreenExit: false,
      },
    });

    for (const [index, q] of questions.entries()) {
      await prisma.mcqQuestion.create({
        data: {
          testId: test.id,
          text: q.text,
          options: q.options,
          correct: q.correct,
          topic: q.topic ?? null,
          position: index,
        },
      });
    }

    console.log(`  ✓ Created "${title}" with ${questions.length} questions`);
  }

  await seedProctoringDemo(prisma, passwordHash);

  console.log(`
Seeded demo data. Every account is email-verified and uses the password ${PASSWORD}

  ${RECRUITER_EMAIL}   recruiter with jobs, applicants, an interview report and assessments
  ${CANDIDATE_EMAIL}   candidate: apply to a job with an assessment to try the exam
  ${PROCTORING_RECRUITER_EMAIL}   recruiter with five finished assessments showing different integrity signals
`);
}

main()
  .catch((err) => {
    console.error("Seeding failed:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
