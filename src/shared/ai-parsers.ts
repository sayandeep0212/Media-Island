export type AiToolSource = "codex" | "claude";

export interface AiSessionUsage {
  sessionId: string;
  tool: AiToolSource;
  model: string;
  cwd: string;
  startedAt: number;
  lastActiveAt: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  hourlyBuckets: number[]; // length 24 for hour of day 0..23
}

export interface ModelPricing {
  inputPerM: number;
  cachedInputPerM: number;
  outputPerM: number;
}

const MODEL_PRICING: Record<string, ModelPricing> = {
  "gpt-5": { inputPerM: 1.25, cachedInputPerM: 0.125, outputPerM: 10 },
  "gpt-5-codex": { inputPerM: 1.25, cachedInputPerM: 0.125, outputPerM: 10 },
  "o3": { inputPerM: 2.0, cachedInputPerM: 0.5, outputPerM: 8 },
  "o4-mini": { inputPerM: 1.1, cachedInputPerM: 0.275, outputPerM: 4.4 },
  "claude-sonnet-4": { inputPerM: 3.0, cachedInputPerM: 0.3, outputPerM: 15 },
  "claude-opus-4": { inputPerM: 15.0, cachedInputPerM: 1.5, outputPerM: 75 },
  "claude-3-5-haiku": { inputPerM: 0.8, cachedInputPerM: 0.08, outputPerM: 4 },
};

export function estimateUsageCostUsd(
  model: string,
  inputTokens: number,
  cachedInputTokens: number,
  outputTokens: number
): number {
  const lower = (model || "").toLowerCase();
  let pricing: ModelPricing = { inputPerM: 2.0, cachedInputPerM: 0.2, outputPerM: 10.0 };
  for (const [key, rates] of Object.entries(MODEL_PRICING)) {
    if (lower.includes(key)) {
      pricing = rates;
      break;
    }
  }
  const billableInput = Math.max(0, inputTokens - cachedInputTokens);
  const usd =
    (billableInput / 1_000_000) * pricing.inputPerM +
    (cachedInputTokens / 1_000_000) * pricing.cachedInputPerM +
    (outputTokens / 1_000_000) * pricing.outputPerM;
  return Number(usd.toFixed(6));
}

export function parseCodexJsonlContent(content: string, fallbackId: string): AiSessionUsage | null {
  const lines = content.split(/\r?\n/);
  let sessionId = fallbackId;
  let model = "gpt-5-codex";
  let cwd = "";
  let startedAt = 0;
  let lastActiveAt = 0;
  let maxInput = 0;
  let maxCached = 0;
  let maxOutput = 0;
  let maxReasoning = 0;
  let maxTotal = 0;
  const hourly = new Array<number>(24).fill(0);

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    let obj: any;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    const ts = obj.timestamp ? Date.parse(obj.timestamp) : 0;
    if (Number.isFinite(ts) && ts > 0) {
      if (!startedAt || ts < startedAt) startedAt = ts;
      if (ts > lastActiveAt) lastActiveAt = ts;
      const hour = new Date(ts).getHours();
      hourly[hour] += 1;
    }

    if (obj.type === "session_meta" && obj.payload) {
      if (obj.payload.id) sessionId = String(obj.payload.id);
      if (obj.payload.cwd) cwd = String(obj.payload.cwd);
    } else if (obj.type === "turn_context" && obj.payload?.model) {
      model = String(obj.payload.model);
    } else if (
      obj.type === "event_msg" &&
      obj.payload?.type === "token_count" &&
      obj.payload?.info?.total_token_usage
    ) {
      const u = obj.payload.info.total_token_usage;
      maxInput = Math.max(maxInput, Number(u.input_tokens || 0));
      maxCached = Math.max(maxCached, Number(u.cached_input_tokens || 0));
      maxOutput = Math.max(maxOutput, Number(u.output_tokens || 0));
      maxReasoning = Math.max(maxReasoning, Number(u.reasoning_output_tokens || 0));
      maxTotal = Math.max(maxTotal, Number(u.total_tokens || 0));
    }
  }

  if (!startedAt && maxTotal === 0) return null;
  const finalTotal = maxTotal || maxInput + maxOutput;
  return {
    sessionId,
    tool: "codex",
    model,
    cwd,
    startedAt: startedAt || Date.now(),
    lastActiveAt: lastActiveAt || startedAt || Date.now(),
    inputTokens: maxInput,
    cachedInputTokens: maxCached,
    outputTokens: maxOutput,
    reasoningTokens: maxReasoning,
    totalTokens: finalTotal,
    estimatedCostUsd: estimateUsageCostUsd(model, maxInput, maxCached, maxOutput),
    hourlyBuckets: hourly,
  };
}

export function parseClaudeJsonlContent(content: string, fallbackId: string): AiSessionUsage | null {
  const lines = content.split(/\r?\n/);
  let sessionId = fallbackId;
  let model = "claude-sonnet-4";
  let cwd = "";
  let startedAt = 0;
  let lastActiveAt = 0;
  let inputTokens = 0;
  let cachedInputTokens = 0;
  let outputTokens = 0;
  const hourly = new Array<number>(24).fill(0);

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    let obj: any;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    const ts = obj.timestamp ? Date.parse(obj.timestamp) : 0;
    if (Number.isFinite(ts) && ts > 0) {
      if (!startedAt || ts < startedAt) startedAt = ts;
      if (ts > lastActiveAt) lastActiveAt = ts;
      hourly[new Date(ts).getHours()] += 1;
    }

    if (obj.sessionId) sessionId = String(obj.sessionId);
    if (obj.cwd) cwd = String(obj.cwd);

    const msg = obj.message;
    if (msg && typeof msg === "object") {
      if (msg.model) model = String(msg.model);
      const u = msg.usage;
      if (u && typeof u === "object") {
        const inp = Number(u.input_tokens || 0);
        const cacheRead = Number(u.cache_read_input_tokens || 0);
        const cacheCreate = Number(u.cache_creation_input_tokens || 0);
        const out = Number(u.output_tokens || 0);
        inputTokens += inp + cacheRead + cacheCreate;
        cachedInputTokens += cacheRead;
        outputTokens += out;
      }
    }
  }

  const totalTokens = inputTokens + outputTokens;
  if (!startedAt && totalTokens === 0) return null;

  return {
    sessionId,
    tool: "claude",
    model,
    cwd,
    startedAt: startedAt || Date.now(),
    lastActiveAt: lastActiveAt || startedAt || Date.now(),
    inputTokens,
    cachedInputTokens,
    outputTokens,
    reasoningTokens: 0,
    totalTokens,
    estimatedCostUsd: estimateUsageCostUsd(model, inputTokens, cachedInputTokens, outputTokens),
    hourlyBuckets: hourly,
  };
}
