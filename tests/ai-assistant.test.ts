import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AiAssistantService,
  getNextPacificMidnightMs,
  isModelNotFoundError,
  isQuotaOrRateLimitError,
  parseAssistantJson,
  parseDurationMs,
} from "../src/main/modules/ai-assistant-service";
import { computeQuotaView, formatResetCountdown } from "../src/shared/ai-quota";
import { SettingsStore } from "../src/main/settings";
import { RemoteCommandSchema } from "../src/shared/protocol";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AI Assistant quota failover, model fallback & quota percentage", () => {
  it("parses JSON directives cleanly including normalized app_name and fenced code blocks", () => {
    const parsed = parseAssistantJson(
      '```json\n{"reply":"Opening Spotify now.","actions":[{"action":"open_app","app_name":"spotify"},{"type":"screenshot"}]}\n```'
    );
    expect(parsed.reply).toBe("Opening Spotify now.");
    expect(parsed.actions).toEqual([
      { type: "open_app", target: "spotify" },
      { type: "capture_screenshot" },
    ]);
    expect(isQuotaOrRateLimitError(429, "rate_limit_exceeded")).toBe(true);
    expect(isQuotaOrRateLimitError(403, "RESOURCE_EXHAUSTED quota limit")).toBe(true);
    expect(isQuotaOrRateLimitError(400, "bad request")).toBe(false);
    expect(isModelNotFoundError(404, "no longer available")).toBe(true);
  });

  it("parses Groq reset durations and formats countdown & percentages", () => {
    expect(parseDurationMs("12.5s")).toBe(12500);
    expect(parseDurationMs("1m26.4s")).toBe(86400);
    expect(parseDurationMs("2h10m")).toBe(7_800_000);
    const nextMid = getNextPacificMidnightMs(Date.now());
    expect(nextMid).toBeGreaterThan(Date.now());

    const now = 1_700_000_000_000;
    expect(formatResetCountdown(now + 45_000, now)).toBe("Resets in 45s");
    expect(formatResetCountdown(now + 125_000, now)).toBe("Resets in 2m 5s");

    const view = computeQuotaView(
      {
        provider: "groq",
        configured: true,
        status: "ready",
        activeModel: "openai/gpt-oss-120b",
        requestsLimit: 1000,
        requestsRemaining: 750,
        requestsUsedToday: 250,
        requestsResetAt: now + 90_000,
        tokensLimit: 8000,
        tokensRemaining: 6400,
        tokensUsedToday: 1600,
        tokensResetAt: now + 10_000,
        remainingPct: 75,
        usedPct: 25,
        cooldownUntil: 0,
        lastUpdatedAt: now,
      },
      "Groq",
      now
    );
    expect(view.remainingPct).toBe(75);
    expect(view.usedPct).toBe(25);
    expect(view.reqText).toBe("750/1000 reqs left");
    expect(view.resetText).toBe("Resets in 1m 30s");
  });

  it("validates remote screenshot, shutdown, restart, aiCommand, and refreshAiQuota schemas", () => {
    expect(RemoteCommandSchema.safeParse({ cmd: "shutdownPc" }).success).toBe(true);
    expect(RemoteCommandSchema.safeParse({ cmd: "restartPc" }).success).toBe(true);
    expect(RemoteCommandSchema.safeParse({ cmd: "captureScreenshot" }).success).toBe(true);
    expect(RemoteCommandSchema.safeParse({ cmd: "refreshAiQuota" }).success).toBe(true);
    expect(
      RemoteCommandSchema.safeParse({ cmd: "aiCommand", value: { prompt: "open chrome" } }).success
    ).toBe(true);
  });

  it("recovers from 404 model deprecation within Gemini and tracks Groq headers + quota failover", async () => {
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

    let geminiCalls = 0;
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("api.groq.com")) {
        return new Response("rate_limit_exceeded", {
          status: 429,
          headers: {
            "x-ratelimit-limit-requests": "1000",
            "x-ratelimit-remaining-requests": "0",
            "x-ratelimit-reset-requests": "45s",
          },
        });
      }
      geminiCalls += 1;
      if (geminiCalls === 1) {
        return new Response(JSON.stringify({ error: { code: 404, message: "no longer available" } }), {
          status: 404,
        });
      }
      return new Response(
        JSON.stringify({
          usageMetadata: { totalTokenCount: 150 },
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

    const quota = svc.getQuotaSnapshot();
    expect(quota.groq.status).toBe("limited");
    expect(quota.groq.remainingPct).toBe(0);
    expect(quota.gemini.requestsUsedToday).toBe(1);
    expect(quota.gemini.tokensUsedToday).toBe(150);

    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("handles Firebase RTDB null-stripped quota objects without throwing", () => {
    const now = 1_700_000_000_000;
    // Simulate Firebase RTDB removing null/undefined keys on Gemini quota
    const rtdbStrippedGemini: any = {
      provider: "gemini",
      configured: true,
      status: "ready",
      activeModel: "gemini-3-flash-preview",
      requestsUsedToday: 2,
      tokensUsedToday: 120,
      cooldownUntil: 0,
      lastUpdatedAt: now,
    };
    const view = computeQuotaView(rtdbStrippedGemini, "Gemini", now);
    expect(view.configured).toBe(true);
    expect(view.reqText).toBe("2 reqs today");
    expect(view.tokText).toBe("120 tok today");
    expect(view.resetText).toBe("Awaiting request");

    const rtdbEmptyGroq: any = {
      provider: "groq",
      configured: true,
      status: "ready",
    };
    const groqView = computeQuotaView(rtdbEmptyGroq, "Groq", now);
    expect(groqView.configured).toBe(true);
    expect(groqView.reqText).toBe("0 reqs today");
    expect(groqView.tokText).toBe("");
  });
});
