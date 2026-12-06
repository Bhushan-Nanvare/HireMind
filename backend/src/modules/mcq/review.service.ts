import { $Enums, Prisma } from "../../generated/prisma";
import { prisma } from "../../shared/prisma";
import { forbidden, notFound } from "../../shared/errors";

export async function getEventsWithCaptures(recruiterId: string, attemptId: string) {
  const attempt = await prisma.mcqAttempt.findUnique({
    where: { id: attemptId },
    include: {
      application: {
        include: {
          jobPosting: { select: { recruiterId: true } },
        },
      },
      events: {
        where: {
          OR: [
            { cameraFrameUrl: { not: null } },
            { screenshotUrl: { not: null } },
          ],
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!attempt) throw notFound("Attempt not found");
  if (attempt.application.jobPosting.recruiterId !== recruiterId) {
    throw forbidden("Not your job posting");
  }

  return attempt.events;
}

export async function reviewEvent(
  recruiterId: string,
  eventId: string,
  status: $Enums.ReviewStatus,
  notes?: string
) {
  const event = await prisma.mcqEvent.findUnique({
    where: { id: eventId },
    include: {
      attempt: {
        include: {
          application: {
            include: {
              jobPosting: { select: { recruiterId: true } },
            },
          },
        },
      },
    },
  });

  if (!event) throw notFound("Event not found");
  if (event.attempt.application.jobPosting.recruiterId !== recruiterId) {
    throw forbidden("Not your job posting");
  }

  return prisma.mcqEvent.update({
    where: { id: eventId },
    data: {
      reviewStatus: status,
      reviewedBy: recruiterId,
      reviewedAt: new Date(),
      ...(notes ? { reviewNotes: notes } : {}),
    },
  });
}

export async function getPendingReviews(recruiterId: string, attemptId?: string) {
  const where: Prisma.McqEventWhereInput = {
    reviewStatus: "PENDING",
    OR: [
      { cameraFrameUrl: { not: null } },
      { screenshotUrl: { not: null } },
    ],
    attempt: {
      application: {
        jobPosting: { recruiterId },
      },
    },
  };

  if (attemptId) {
    where.attemptId = attemptId;
  }

  return prisma.mcqEvent.findMany({
    where,
    include: {
      attempt: {
        include: {
          application: {
            include: {
              candidate: { select: { id: true, fullName: true } },
              jobPosting: { select: { id: true, title: true } },
            },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}
