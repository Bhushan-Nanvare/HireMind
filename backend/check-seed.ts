import { PrismaClient } from "./generated/prisma";

const prisma = new PrismaClient();

async function main() {
  const users = await prisma.user.findMany({
    where: { email: { contains: "hiremind.test" } },
    select: { email: true, role: true },
  });
  
  console.log("Found users:", users.length);
  users.forEach(u => console.log(`  - ${u.email} (${u.role})`));
  
  const attempts = await prisma.mcqAttempt.count();
  console.log(`\nMCQ Attempts: ${attempts}`);
  
  const events = await prisma.mcqEvent.count();
  console.log(`Proctoring Events: ${events}`);
}

main()
  .finally(() => prisma.$disconnect());
