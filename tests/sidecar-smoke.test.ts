import { execFileSync, spawn } from "child_process";
import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const SIDECAR = path.resolve(__dirname, "..", "app", "bin", "media-island-core.exe");

describe("Rust native sidecar smoke test", () => {
  it.skipIf(!fs.existsSync(SIDECAR))("responds to --oneshot-status and --oneshot-sessions with valid JSON", () => {
    const statusOut = execFileSync(SIDECAR, ["--oneshot-status"], { encoding: "utf8" });
    const statusJson = JSON.parse(statusOut);
    expect(typeof statusJson.cpuPct).toBe("number");
    expect(typeof statusJson.ramTotalGb).toBe("number");

    const sessionsOut = execFileSync(SIDECAR, ["--oneshot-sessions"], { encoding: "utf8" });
    const sessionsJson = JSON.parse(sessionsOut);
    expect(Array.isArray(sessionsJson.sessions)).toBe(true);
  });

  it.skipIf(!fs.existsSync(SIDECAR))("speaks NDJSON ping/pong over stdio and shuts down cleanly", async () => {
    const result = await new Promise<{ pong: boolean; exitCode: number | null }>((resolve, reject) => {
      const child = spawn(SIDECAR, [], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
      let sawPong = false;
      let buf = "";

      const timeout = setTimeout(() => {
        child.kill();
        reject(new Error("Sidecar stdio test timed out"));
      }, 6000);

      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        buf += chunk;
        for (const line of buf.split("\n")) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("{")) continue;
          try {
            const msg = JSON.parse(trimmed);
            if (msg.type === "ready") {
              child.stdin.write(JSON.stringify({ type: "ping", id: "t1" }) + "\n");
            } else if (msg.type === "pong" && msg.id === "t1") {
              sawPong = true;
              child.stdin.write(JSON.stringify({ type: "shutdown" }) + "\n");
            }
          } catch {
            // partial line
          }
        }
      });

      child.on("exit", (code) => {
        clearTimeout(timeout);
        resolve({ pong: sawPong, exitCode: code });
      });
    });

    expect(result.pong).toBe(true);
    expect(result.exitCode).toBe(0);
  });
});
