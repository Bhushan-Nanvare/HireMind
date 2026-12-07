import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";

// Screenshot/capture storage
const UPLOAD_DIR = process.env.UPLOAD_DIR || "uploads/captures";

// Resume and audio file storage
const LOCAL_STORAGE_DIR = "uploads";

/** Returns "s3:<key>" for S3 storage, or a local path like "uploads/resumes/abc123.pdf" for local disk. */
export type StoredRef = string;

interface StoreOptions {
  folder: string;
  contentType: string;
  fileName?: string;
}

let s3Client: S3Client | undefined;

function getS3Client(): S3Client {
  if (!s3Client) {
    const driver = process.env.STORAGE_DRIVER || "local";
    if (driver !== "s3") throw new Error("S3 client requested but STORAGE_DRIVER is not s3");
    s3Client = new S3Client({
      region: process.env.S3_REGION,
      endpoint: process.env.S3_ENDPOINT,
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID!,
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!,
      },
    });
  }
  return s3Client;
}

/**
 * Moves a file from the multer temp location into storage (S3 or local disk) and returns a ref.
 * The temp file is deleted after upload.
 */
export async function storeUpload(tempPath: string, options: StoreOptions): Promise<StoredRef> {
  const extension = path.extname(options.fileName || tempPath);
  const key = `${options.folder}/${crypto.randomBytes(16).toString("hex")}${extension}`;
  const driver = process.env.STORAGE_DRIVER || "local";

  if (driver === "s3") {
    const fileBuffer = await fs.readFile(tempPath);
    await getS3Client().send(
      new PutObjectCommand({
        Bucket: process.env.S3_BUCKET!,
        Key: key,
        Body: fileBuffer,
        ContentType: options.contentType,
      })
    );
    await fs.unlink(tempPath).catch(() => {});
    return `s3:${key}`;
  } else {
    // Local storage
    const localPath = path.join(LOCAL_STORAGE_DIR, key);
    await fs.mkdir(path.dirname(localPath), { recursive: true });
    await fs.rename(tempPath, localPath);
    return localPath;
  }
}

/**
 * Opens a stored file for reading. Returns a readable stream for S3, or an object with
 * createReadStream for local files.
 */
export async function openStored(ref: StoredRef): Promise<{ createReadStream: () => NodeJS.ReadableStream }> {
  if (ref.startsWith("s3:")) {
    const key = ref.slice(3);
    const response = await getS3Client().send(
      new GetObjectCommand({
        Bucket: process.env.S3_BUCKET!,
        Key: key,
      })
    );
    if (!response.Body) throw new Error("S3 object has no body");
    // S3 SDK returns a readable stream
    return {
      createReadStream: () => response.Body as NodeJS.ReadableStream,
    };
  } else {
    // Local file
    const localPath = path.resolve(ref);
    return {
      createReadStream: () => require("fs").createReadStream(localPath),
    };
  }
}

/**
 * Deletes a stored file. Safe to call even if the file doesn't exist.
 */
export async function deleteStored(ref: StoredRef): Promise<void> {
  try {
    if (ref.startsWith("s3:")) {
      const key = ref.slice(3);
      await getS3Client().send(
        new DeleteObjectCommand({
          Bucket: process.env.S3_BUCKET!,
          Key: key,
        })
      );
    } else {
      // Local file
      await fs.unlink(path.resolve(ref));
    }
  } catch (err) {
    // Ignore errors - file may not exist
  }
}

// Screenshot capture functions (keeping existing functionality)
export async function saveCapture(base64Data: string, attemptId: string, type: "camera" | "screen"): Promise<string> {
  const buffer = Buffer.from(base64Data.replace(/^data:image\/\w+;base64,/, ''), 'base64');
  const filename = `${attemptId}-${type}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.jpg`;
  const filepath = path.join(UPLOAD_DIR, filename);
  
  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  await fs.writeFile(filepath, buffer);
  
  return `/${UPLOAD_DIR}/${filename}`;
}

export async function deleteCapture(url: string): Promise<void> {
  try {
    const filepath = path.join(process.cwd(), url);
    await fs.unlink(filepath);
  } catch {
    // Ignore errors
  }
}

export async function cleanupOldCaptures(): Promise<number> {
  const ninetyDaysAgo = Date.now() - (90 * 24 * 60 * 60 * 1000);
  let deleted = 0;
  
  try {
    const files = await fs.readdir(UPLOAD_DIR);
    
    for (const file of files) {
      const filepath = path.join(UPLOAD_DIR, file);
      const stats = await fs.stat(filepath);
      
      if (stats.mtimeMs < ninetyDaysAgo) {
        await fs.unlink(filepath);
        deleted++;
      }
    }
  } catch {
    // Ignore errors
  }
  
  return deleted;
}
