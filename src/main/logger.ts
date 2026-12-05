import fs from "fs";
import path from "path";

const MAX_LOG_BYTES = 1_500_000;
const MAX_BACKUPS = 3;

export class AppLogger {
  private logDir: string;
  private logFile: string;
  private buffer: string[] = [];

  constructor(userDataDir: string) {
    this.logDir = path.join(userDataDir, "logs");
    this.logFile = path.join(this.logDir, "media-island.log");
    try {
      fs.mkdirSync(this.logDir, { recursive: true });
    } catch {
      // ignore during read-only probes
    }
  }

  getLogDir(): string {
    return this.logDir;
  }

  getLogFile(): string {
    return this.logFile;
  }

  info(scope: string, message: string, meta?: unknown): void {
    this.write("INFO", scope, message, meta);
  }

  warn(scope: string, message: string, meta?: unknown): void {
    this.write("WARN", scope, message, meta);
  }

  error(scope: string, message: string, meta?: unknown): void {
    this.write("ERROR", scope, message, meta);
  }

  private write(level: "INFO" | "WARN" | "ERROR", scope: string, message: string, meta?: unknown): void {
    const ts = new Date().toISOString();
    let suffix = "";
    if (meta !== undefined) {
      try {
        suffix = " " + JSON.stringify(meta);
      } catch {
        suffix = " [unserializable]";
      }
    }
    const line = `${ts} [${level}] [${scope}] ${message}${suffix}`;
    this.buffer.push(line);
    if (this.buffer.length > 300) {
      this.buffer.shift();
    }

    if (level === "ERROR") {
      console.error(line);
    } else if (level === "WARN") {
      console.warn(line);
    }

    try {
      this.rotateIfNeeded();
      fs.appendFileSync(this.logFile, line + "\n", "utf8");
    } catch {
      // ignore disk failure
    }
  }

  private rotateIfNeeded(): void {
    if (!fs.existsSync(this.logFile)) return;
    const stat = fs.statSync(this.logFile);
    if (stat.size < MAX_LOG_BYTES) return;

    for (let i = MAX_BACKUPS - 1; i >= 1; i--) {
      const older = `${this.logFile}.${i}`;
      const next = `${this.logFile}.${i + 1}`;
      if (fs.existsSync(older)) {
        try {
          if (i === MAX_BACKUPS - 1) fs.unlinkSync(older);
          else fs.renameSync(older, next);
        } catch {
          // ignore
        }
      }
    }
    try {
      fs.renameSync(this.logFile, `${this.logFile}.1`);
    } catch {
      // ignore
    }
  }

  getRecentLines(limit = 120): string[] {
    return this.buffer.slice(-limit);
  }
}
