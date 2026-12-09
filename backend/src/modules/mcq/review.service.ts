import type { $Enums } from "../../../generated/prisma";
import { prisma } from "../../shared/prisma";
import { notFound } from "../../shared/errors";

async function loadOwnedEvent(userId: string, eventId: string) {
  const event = await prisma.mcqEvent.findFirst({
    where: { id: eventId, attempt: { application: { jobPosting: { recruiter: { userId } } } } },
    select: { id: true, cameraFrameUrl: true, screenshotUrl: true },
  });
  if (!event) throw notFound("Event not found or doesn't belong to you");
  return event;
}

export async function getCaptureRef(userId: string, eventId: string, kind: "camera" | "screen"): Promise<string> {
  const event = await loadOwnedEvent(userId, eventId);
  const ref = kind === "camera" ? event.cameraFrameUrl : event.screenshotUrl;
  if (!ref) throw notFound("This capture is no longer available");
  return ref;
}

export async function reviewEvent(
  userId: string,
  eventId: string,
  review: { status: Exclude<$Enums.ReviewStatus, "PENDING">; notes?: string | undefined }
) {
  await loadOwnedEvent(userId, eventId);
  await prisma.mcqEvent.update({
    where: { id: eventId },
    data: { reviewStatus: review.status, reviewNotes: review.notes || null, reviewedAt: new Date() },
  });
}
