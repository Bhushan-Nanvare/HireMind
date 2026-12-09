import { prisma } from "../../shared/prisma";
import { badRequest } from "../../shared/errors";
import { logger } from "../../shared/logger";
import { deleteStored, storeBuffer } from "../../shared/storage";

export const CAPTURE_RETENTION_DAYS = 90;

const FORMATS = {
  jpeg: { contentType: "image/jpeg", extension: ".jpg", magic: [0xff, 0xd8, 0xff] },
  png: { contentType: "image/png", extension: ".png", magic: [0x89, 0x50, 0x4e, 0x47] },
} as const;

/** Data URLs as the browser's canvas produces them; the controller validates the shape and size. */
export const CAPTURE_DATA_URL = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/;

function decode(dataUrl: string) {
  const match = CAPTURE_DATA_URL.exec(dataUrl);
  const format = match ? FORMATS[match[1] as keyof typeof FORMATS] : undefined;
  const data = match ? Buffer.from(match[2] as string, "base64") : Buffer.alloc(0);
  if (!format || !format.magic.every((byte, index) => data[index] === byte)) {
    throw badRequest("A capture must be a JPEG or PNG image");
  }
  return { data, format };
}

/** Checks every image before storing any, so a bad request never leaves files behind. */
export async function storeCaptures(evidence: { cameraFrame?: string | undefined; screenshot?: string | undefined }) {
  const camera = evidence.cameraFrame ? decode(evidence.cameraFrame) : null;
  const screen = evidence.screenshot ? decode(evidence.screenshot) : null;
  const store = (image: ReturnType<typeof decode>) =>
    storeBuffer(image.data, { folder: "captures", contentType: image.format.contentType, extension: image.format.extension });

  return {
    cameraFrameUrl: camera ? await store(camera) : null,
    screenshotUrl: screen ? await store(screen) : null,
  };
}

export const captureContentType = (ref: string) => (ref.endsWith(".png") ? "image/png" : "image/jpeg");

/** Deletes camera frames and screenshots older than the retention period. The events themselves are kept. */
export async function purgeExpiredCaptures(): Promise<number> {
  const cutoff = new Date(Date.now() - CAPTURE_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const expired = await prisma.mcqEvent.findMany({
    where: { createdAt: { lt: cutoff }, OR: [{ cameraFrameUrl: { not: null } }, { screenshotUrl: { not: null } }] },
    select: { id: true, cameraFrameUrl: true, screenshotUrl: true },
  });

  for (const event of expired) {
    for (const ref of [event.cameraFrameUrl, event.screenshotUrl]) if (ref) await deleteStored(ref);
  }
  if (expired.length > 0) {
    await prisma.mcqEvent.updateMany({
      where: { id: { in: expired.map((event) => event.id) } },
      data: { cameraFrameUrl: null, screenshotUrl: null },
    });
    logger.info("Expired exam captures deleted", { events: expired.length });
  }
  return expired.length;
}

/** Runs the purge now and then once a day, without keeping the process alive on its own. */
export function scheduleCapturePurge(): void {
  const run = () =>
    purgeExpiredCaptures().catch((err) =>
      logger.warn("Capture purge failed", { reason: err instanceof Error ? err.message : String(err) })
    );
  void run();
  setInterval(run, 24 * 60 * 60 * 1000).unref();
}
