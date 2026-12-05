import { describe, expect, it } from "vitest";
import { parseClaudeJsonlContent, parseCodexJsonlContent } from "../src/shared/ai-parsers";

describe("AI coding local JSONL parsers", () => {
  it("parses OpenAI Codex session rollout JSONL records", () => {
    const sample = [
      JSON.stringify({
        timestamp: "2026-12-05T10:00:00.000Z",
        type: "session_meta",
        payload: { id: "codex-1", cwd: "c:\\work\\app" },
      }),
      JSON.stringify({
        timestamp: "2026-12-05T10:01:00.000Z",
        type: "turn_context",
        payload: { model: "gpt-5-codex" },
      }),
      JSON.stringify({
        timestamp: "2026-12-05T10:02:00.000Z",
        type: "event_msg",
        payload: {
          type: "token_count",
          info: {
            total_token_usage: {
              input_tokens: 100_000,
              cached_input_tokens: 60_000,
              output_tokens: 5_000,
              reasoning_output_tokens: 1_000,
              total_tokens: 105_000,
            },
          },
        },
      }),
    ].join("\n");

    const parsed = parseCodexJsonlContent(sample, "fallback");
    expect(parsed?.sessionId).toBe("codex-1");
    expect(parsed?.model).toBe("gpt-5-codex");
    expect(parsed?.totalTokens).toBe(105_000);
    expect(parsed?.estimatedCostUsd).toBeGreaterThan(0);
  });

  it("parses Claude Code project JSONL usage records", () => {
    const sample = [
      JSON.stringify({
        timestamp: "2026-12-05T12:15:00.000Z",
        sessionId: "claude-sess-9",
        cwd: "c:\\work\\app",
        message: {
          role: "assistant",
          model: "claude-sonnet-4-20250514",
          usage: {
            input_tokens: 20_000,
            cache_read_input_tokens: 10_000,
            output_tokens: 2_000,
          },
        },
      }),
    ].join("\n");

    const parsed = parseClaudeJsonlContent(sample, "fallback");
    expect(parsed?.sessionId).toBe("claude-sess-9");
    expect(parsed?.inputTokens).toBe(30_000);
    expect(parsed?.outputTokens).toBe(2_000);
    expect(parsed?.totalTokens).toBe(32_000);
  });
});
