import fs from "fs/promises";
import path from "path";
import crypto from "crypto";

const UPLOAD_DIR = process.env.UPLOAD_DIR || "uploads/captures";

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
  }
  
  return deleted;
}
