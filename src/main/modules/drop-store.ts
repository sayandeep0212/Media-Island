import crypto from "crypto";
import { EventEmitter } from "events";
import fs from "fs";
import os from "os";
import path from "path";

export const MAX_DROP_BYTES = 50 * 1024 * 1024; // 50 MB cap
const DROP_TTL_MS = 24 * 60 * 60_000;

export interface DropItem {
  id: string;
  direction: "pc-to-phone" | "phone-to-pc";
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  localPath: string;
  createdAt: number;
  expiresAt: number;
  status: "ready" | "downloaded";
}

export class DropStore extends EventEmitter {
  private items: DropItem[] = [];
  private receiveDir: string;

  constructor(downloadsDir?: string) {
    super();
    this.receiveDir = path.join(
      downloadsDir || path.join(os.homedir(), "Downloads"),
      "Media Island Drops"
    );
  }

  getReceiveDir(): string {
    fs.mkdirSync(this.receiveDir, { recursive: true });
    return this.receiveDir;
  }

  list(): DropItem[] {
    const now = Date.now();
    this.items = this.items.filter((i) => i.expiresAt > now && fs.existsSync(i.localPath));
    return this.items;
  }

  offerFromPc(filePaths: string[]): { added: DropItem[]; rejected: string[] } {
    const added: DropItem[] = [];
    const rejected: string[] = [];

    for (const filePath of filePaths) {
      if (!filePath || !fs.existsSync(filePath)) {
        rejected.push(`${path.basename(filePath || "file")}: not found`);
        continue;
      }
      const stat = fs.statSync(filePath);
      if (!stat.isFile()) {
        rejected.push(`${path.basename(filePath)}: folders not supported directly`);
        continue;
      }
      if (stat.size > MAX_DROP_BYTES) {
        rejected.push(`${path.basename(filePath)}: exceeds 50 MB limit`);
        continue;
      }

      const now = Date.now();
      const item: DropItem = {
        id: crypto.randomUUID(),
        direction: "pc-to-phone",
        fileName: path.basename(filePath),
        mimeType: guessMime(filePath),
        sizeBytes: stat.size,
        localPath: filePath,
        createdAt: now,
        expiresAt: now + DROP_TTL_MS,
        status: "ready",
      };
      this.items.unshift(item);
      added.push(item);
    }

    if (added.length > 0) this.emit("change", this.list());
    return { added, rejected };
  }

  saveUploadFromPhone(fileName: string, data: Buffer): DropItem {
    if (data.length > MAX_DROP_BYTES) {
      throw new Error("File exceeds 50 MB Drop limit");
    }
    const dir = this.getReceiveDir();
    const safeName = path.basename(fileName || "upload.bin").replace(/[<>:"/\\|?*]+/g, "_");
    const targetPath = path.join(dir, `${Date.now()}-${safeName}`);
    fs.writeFileSync(targetPath, data);

    const now = Date.now();
    const item: DropItem = {
      id: crypto.randomUUID(),
      direction: "phone-to-pc",
      fileName: safeName,
      mimeType: guessMime(safeName),
      sizeBytes: data.length,
      localPath: targetPath,
      createdAt: now,
      expiresAt: now + DROP_TTL_MS,
      status: "ready",
    };
    this.items.unshift(item);
    this.emit("change", this.list());
    return item;
  }

  getItem(id: string): DropItem | undefined {
    return this.list().find((i) => i.id === id);
  }

  markDownloaded(id: string): void {
    this.items = this.items.map((i) => (i.id === id ? { ...i, status: "downloaded" } : i));
    this.emit("change", this.list());
  }

  remove(id: string): DropItem[] {
    this.items = this.items.filter((i) => i.id !== id);
    this.emit("change", this.list());
    return this.list();
  }
}

function guessMime(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  const map: Record<string, string> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".md": "text/markdown",
    ".json": "application/json",
    ".mp3": "audio/mpeg",
    ".mp4": "video/mp4",
    ".zip": "application/zip",
  };
  return map[ext] || "application/octet-stream";
}
