import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AiAssistantService,
  isQuotaOrRateLimitError,
  parseAssistantJson,
} from "../src/main/modules/ai-assistant-service";
import { SettingsStore } from "../src/main/settings";
import { RemoteCommandSchema } from "../src/shared/protocol";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AI Assistant quota failover & remote actions", () => {
  it("parses JSON directives cleanly including fenced code blocks", () => {
    const parsed = parseAssistantJson(
      '```json\n{"reply":"Opening Spotify now.","actions":[{"type":"open_app","target":"spotify"}]}\n```'
    );
    expect(parsed.reply).toBe("Opening Spotify now.");
    expect(parsed.actions).toEqual([{ type: "open_app", target: "spotify" }]);
    expect(isQuotaOrRateLimitError(429, "rate_limit_exceeded")).toBe(true);
    expect(isQuotaOrRateLimitError(403, "RESOURCE_EXHAUSTED quota limit")).toBe(true);
    expect(isQuotaOrRateLimitError(400, "bad request")).toBe(false);
  });

  it("validates new remote screenshot, shutdown, restart, and aiCommand schemas", () => {
    expect(RemoteCommandSchema.safeParse({ cmd: "shutdownPc" }).success).toBe(true);
    expect(RemoteCommandSchema.safeParse({ cmd: "restartPc" }).success).toBe(true);
    expect(RemoteCommandSchema.safeParse({ cmd: "captureScreenshot" }).success).toBe(true);
    expect(
      RemoteCommandSchema.safeParse({ cmd: "aiCommand", value: { prompt: "open chrome" } }).success
    ).toBe(true);
  });

  it("fails over automatically from Groq 429 quota error to Gemini and runs actions", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mi-ai-test-"));
    const store = new SettingsStore(dir, {});
    store.update({
      groqApiKey: "gsk_test",
      geminiApiKey: "AIza_test",
      aiPrimaryProvider: "groq",
    });

    const executed: string[] = [];
    const svc = new AiAssistantService(store, async (act) => {
      executed.push(`${act.type}:${act.target}`);
      return "Opened spotify";
    });

    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("api.groq.com")) {
        return new Response("rate_limit_exceeded", { status: 429 });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      reply: "Launching Spotify on your PC.",
                      actions: [{ type: "open_app", target: "spotify" }],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });
    vi.stubGlobal("fetch", fetchMock as any);

    const res = await svc.handleInput({ prompt: "Open Spotify", source: "mobile" });
    expect(res.providerUsed).toBe("gemini");
    expect(res.failoverNotice).toContain("Switched to Gemini");
    expect(res.actionsExecuted).toEqual(["Opened spotify"]);
    expect(executed).toEqual(["open_app:spotify"]);

    fs.rmSync(dir, { recursive: true, force: true });
  });
});
