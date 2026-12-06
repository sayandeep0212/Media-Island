import fs from "fs";
import path from "path";
import { EventEmitter } from "events";
import type { SettingsStore } from "../settings";

export type AiProviderId = "groq" | "gemini";

export interface AiActionDirective {
  type:
    | "open_app"
    | "media_control"
    | "system_control"
    | "timer_action"
    | "create_note"
    | "capture_screenshot";
  target?: string;
  action?: string;
  value?: string | number | boolean;
  title?: string;
  body?: string;
}

export interface AiChatMessage {
  id: string;
  role: "user" | "assistant";
  source: "desktop" | "mobile";
  inputMode: "text" | "voice";
  text: string;
  providerUsed?: AiProviderId;
  modelUsed?: string;
  failoverNotice?: string;
  actionsExecuted?: string[];
  ts: number;
}

export interface ProviderQuotaInfo {
  provider: AiProviderId;
  configured: boolean;
  status: "ready" | "limited" | "no_key" | "error";
  activeModel: string;
  requestsLimit: number | null;
  requestsRemaining: number | null;
  requestsUsedToday: number;
  requestsResetAt: number | null;
  requestsResetLabel: string;
  tokensLimit: number | null;
  tokensRemaining: number | null;
  tokensUsedToday: number;
  tokensResetAt: number | null;
  remainingPct: number | null;
  usedPct: number | null;
  cooldownUntil: number;
  lastUpdatedAt: number;
  lastError?: string;
  source: "headers" | "estimated" | "none";
}

export interface AiQuotaSnapshot {
  primaryProvider: AiProviderId;
  groq: ProviderQuotaInfo;
  gemini: ProviderQuotaInfo;
  updatedAt: number;
}

export type ActionExecutorFn = (action: AiActionDirective) => Promise<string>;

const GROQ_CHAT_MODELS = [
  "openai/gpt-oss-120b",
  "qwen/qwen3.8-27b",
  "openai/gpt-oss-20b",
  "allam-2-7b",
];

const GROQ_WHISPER_MODELS = ["whisper-large-v3-turbo", "whisper-large-v3"];

const GEMINI_CHAT_MODELS = [
  "gemini-3-flash-preview",
  "gemini-3.1-flash-lite-preview",
  "gemini-flash-latest",
];

const GEMINI_DEFAULT_RPD = 250;

const SYSTEM_PROMPT = `You are Media Island Assistant running on the user's Windows PC.
Respond ONLY as a valid JSON object (no markdown fences, no commentary) with keys:
{
  "reply": "concise helpful answer (max 3 sentences unless asked for detail)",
  "actions": [
    // Zero or more PC actions requested by the user:
    // { "type": "open_app", "target": "spotify|chrome|vscode|whatsapp|telegram|terminal|calculator|files|notepad|settings|https://..." }
    // { "type": "media_control", "action": "play|pause|playpause|next|prev|stop" }
    // { "type": "system_control", "action": "set_volume|mute|unmute|lock|sleep|restart|shutdown|toggle_glow|blackout|switch_module", "value": ... }
    // { "type": "capture_screenshot" }
    // { "type": "timer_action", "action": "start_pomodoro|pause_pomodoro|add_water|set_countdown", "value": minutes }
    // { "type": "create_note", "title": "...", "body": "..." }
  ]
}
If the user only asks a question (no PC action needed), set "actions": [] and give a clear, concise answer.`;

export function isQuotaOrRateLimitError(status: number, bodyText: string): boolean {
  if (status === 429 || status === 402) return true;
  const lower = bodyText.toLowerCase();
  if (
    status === 403 &&
    (lower.includes("quota") ||
      lower.includes("rate") ||
      lower.includes("exceeded") ||
      lower.includes("limit"))
  ) {
    return true;
  }
  return (
    lower.includes("rate_limit_exceeded") ||
    lower.includes("resource_exhausted") ||
    lower.includes("quota exceeded") ||
    lower.includes("insufficient_quota")
  );
}

export function isModelNotFoundError(status: number, bodyText: string): boolean {
  if (status === 404) return true;
  const lower = bodyText.toLowerCase();
  return (
    lower.includes("model_not_found") ||
    lower.includes("no longer available") ||
    lower.includes("is not found for api version") ||
    lower.includes("does not exist or you do not have access")
  );
}

export function parseDurationMs(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const str = String(raw).trim();
  if (!str) return null;

  // Numeric seconds only
  if (/^\d+(?:\.\d+)?$/.test(str)) {
    return Math.round(parseFloat(str) * 1000);
  }

  let totalMs = 0;
  let matched = false;
  const re = /(\d+(?:\.\d+)?)(ms|h|m|s)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(str)) !== null) {
    matched = true;
    const val = parseFloat(m[1]);
    const unit = m[2].toLowerCase();
    if (unit === "h") totalMs += val * 3_600_000;
    else if (unit === "m") totalMs += val * 60_000;
    else if (unit === "s") totalMs += val * 1000;
    else if (unit === "ms") totalMs += val;
  }
  return matched ? Math.max(100, Math.round(totalMs)) : null;
}

export function getPacificDayKey(nowMs = Date.now()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(nowMs));
    const y = parts.find((p) => p.type === "year")?.value ?? "1970";
    const m = parts.find((p) => p.type === "month")?.value ?? "01";
    const d = parts.find((p) => p.type === "day")?.value ?? "01";
    return `${y}-${m}-${d}`;
  } catch {
    return new Date(nowMs).toISOString().slice(0, 10);
  }
}

export function getNextPacificMidnightMs(nowMs = Date.now()): number {
  const dayKey = getPacificDayKey(nowMs);
  // Binary search or step forward from +1m to +26h in 1m steps, then refine to exact second
  let lo = nowMs + 60_000;
  let hi = nowMs + 26 * 3_600_000;
  // Find first instant whose Pacific date differs from current dayKey
  while (hi - lo > 60_000) {
    const mid = Math.floor((lo + hi) / 2);
    if (getPacificDayKey(mid) === dayKey) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return Math.ceil(hi / 60_000) * 60_000;
}

function normalizeDirective(raw: any): AiActionDirective | null {
  if (!raw || typeof raw !== "object") return null;
  let t = String(raw.type || raw.action || "").trim().toLowerCase();
  if (!t) return null;

  if (t === "open" || t === "launch" || t === "open_app") {
    const target = String(
      raw.target || raw.app_name || raw.app || raw.name || raw.value || ""
    ).trim();
    return target ? { type: "open_app", target } : null;
  }
  if (t === "screenshot" || t === "capture_screenshot" || t === "take_screenshot") {
    return { type: "capture_screenshot" };
  }
  if (
    t === "media_control" ||
    t === "media" ||
    ["play", "pause", "playpause", "next", "prev", "stop"].includes(t)
  ) {
    return {
      type: "media_control",
      action: String(raw.action && raw.type ? raw.action : t),
    };
  }
  if (t === "system_control" || t === "system") {
    return {
      type: "system_control",
      action: String(raw.action || ""),
      value: raw.value,
    };
  }
  if (t === "timer_action" || t === "timer") {
    return {
      type: "timer_action",
      action: String(raw.action || ""),
      value: raw.value,
    };
  }
  if (t === "create_note" || t === "note") {
    return {
      type: "create_note",
      title: raw.title ? String(raw.title) : "AI Note",
      body: String(raw.body || raw.text || raw.content || ""),
    };
  }
  return null;
}

export function parseAssistantJson(rawText: string): {
  reply: string;
  actions: AiActionDirective[];
} {
  let cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  // Extract outermost JSON object if the model wrapped it in text
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace && !cleaned.startsWith("{")) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }

  try {
    const obj = JSON.parse(cleaned) as { reply?: unknown; actions?: unknown };
    const reply =
      typeof obj.reply === "string" && obj.reply.trim()
        ? obj.reply.trim()
        : "Done.";
    const actions = Array.isArray(obj.actions)
      ? (obj.actions
          .map(normalizeDirective)
          .filter((a): a is AiActionDirective => Boolean(a)))
      : [];
    return { reply, actions };
  } catch {
    return { reply: rawText.trim() || "No response.", actions: [] };
  }
}

function defaultProviderQuota(
  provider: AiProviderId,
  configured: boolean
): ProviderQuotaInfo {
  return {
    provider,
    configured,
    status: configured ? "ready" : "no_key",
    activeModel:
      provider === "groq" ? GROQ_CHAT_MODELS[0] : GEMINI_CHAT_MODELS[0],
    requestsLimit: provider === "gemini" ? GEMINI_DEFAULT_RPD : null,
    requestsRemaining: provider === "gemini" ? GEMINI_DEFAULT_RPD : null,
    requestsUsedToday: 0,
    requestsResetAt:
      provider === "gemini" ? getNextPacificMidnightMs() : null,
    requestsResetLabel:
      provider === "gemini" ? "Resets daily (midnight PT)" : "Pending check",
    tokensLimit: null,
    tokensRemaining: null,
    tokensUsedToday: 0,
    tokensResetAt: null,
    remainingPct: configured && provider === "gemini" ? 100 : null,
    usedPct: configured && provider === "gemini" ? 0 : null,
    cooldownUntil: 0,
    lastUpdatedAt: 0,
    source: configured && provider === "gemini" ? "estimated" : "none",
  };
}

function clampPct(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n * 10) / 10));
}

function stripMimeParams(mimeType: string): string {
  return (mimeType || "audio/webm").split(";")[0].trim() || "audio/webm";
}

interface PersistedQuotaFile {
  dayKey: string;
  groq: ProviderQuotaInfo;
  gemini: ProviderQuotaInfo;
}

export class AiAssistantService extends EventEmitter {
  private messages: AiChatMessage[] = [];
  private busy = false;
  private cooldownUntil: Record<AiProviderId, number> = { groq: 0, gemini: 0 };
  private discoveredModel: Partial<Record<AiProviderId, string>> = {};
  private quotaFilePath: string | null = null;
  private quotaDayKey = getPacificDayKey();
  private quotaState: Record<AiProviderId, ProviderQuotaInfo>;

  constructor(
    private readonly settingsStore: SettingsStore,
    private readonly executeAction: ActionExecutorFn,
    storageDir?: string
  ) {
    super();
    const s = this.settingsStore.get();
    this.quotaState = {
      groq: defaultProviderQuota("groq", Boolean(s.groqApiKey?.trim())),
      gemini: defaultProviderQuota("gemini", Boolean(s.geminiApiKey?.trim())),
    };
    if (storageDir) {
      this.quotaFilePath = path.join(storageDir, "ai-quota-state.json");
      this.loadQuotaFile();
    }
  }

  private loadQuotaFile(): void {
    if (!this.quotaFilePath || !fs.existsSync(this.quotaFilePath)) return;
    try {
      const raw = JSON.parse(
        fs.readFileSync(this.quotaFilePath, "utf8")
      ) as PersistedQuotaFile;
      if (raw && raw.dayKey === this.quotaDayKey) {
        if (raw.groq) this.quotaState.groq = { ...this.quotaState.groq, ...raw.groq };
        if (raw.gemini) {
          this.quotaState.gemini = { ...this.quotaState.gemini, ...raw.gemini };
        }
      }
    } catch {
      // ignore corrupted cache
    }
  }

  private saveQuotaFile(): void {
    if (!this.quotaFilePath) return;
    try {
      const payload: PersistedQuotaFile = {
        dayKey: this.quotaDayKey,
        groq: this.quotaState.groq,
        gemini: this.quotaState.gemini,
      };
      fs.writeFileSync(this.quotaFilePath, JSON.stringify(payload, null, 2), "utf8");
    } catch {
      // ignore disk write issues
    }
  }

  private rolloverIfNewDay(): void {
    const today = getPacificDayKey();
    if (today === this.quotaDayKey) return;
    this.quotaDayKey = today;
    const g = this.quotaState.gemini;
    g.requestsUsedToday = 0;
    g.tokensUsedToday = 0;
    g.requestsLimit = g.requestsLimit ?? GEMINI_DEFAULT_RPD;
    g.requestsRemaining = g.requestsLimit;
    g.requestsResetAt = getNextPacificMidnightMs();
    g.remainingPct = g.configured ? 100 : null;
    g.usedPct = g.configured ? 0 : null;
    g.cooldownUntil = 0;
    g.lastError = undefined;
    g.status = g.configured ? "ready" : "no_key";

    const q = this.quotaState.groq;
    q.requestsUsedToday = 0;
    q.tokensUsedToday = 0;
    q.cooldownUntil = 0;
    q.lastError = undefined;
    if (q.requestsLimit && q.requestsResetAt && Date.now() >= q.requestsResetAt) {
      q.requestsRemaining = q.requestsLimit;
      q.remainingPct = 100;
      q.usedPct = 0;
    }
    this.saveQuotaFile();
  }

  getHistory(): AiChatMessage[] {
    return this.messages;
  }

  clearHistory(): AiChatMessage[] {
    this.messages = [];
    this.emit("change", this.messages);
    return this.messages;
  }

  getQuotaSnapshot(): AiQuotaSnapshot {
    this.rolloverIfNewDay();
    const s = this.settingsStore.get();
    const now = Date.now();

    const syncConfig = (p: AiProviderId, hasKey: boolean): ProviderQuotaInfo => {
      const info = { ...this.quotaState[p], configured: hasKey };
      if (!hasKey) {
        info.status = "no_key";
        info.remainingPct = null;
        info.usedPct = null;
        return info;
      }
      if (info.cooldownUntil > 0 && now >= info.cooldownUntil) {
        info.cooldownUntil = 0;
        info.lastError = undefined;
        info.status = "ready";
        if (info.requestsLimit && info.requestsRemaining === 0 && info.requestsResetAt && now >= info.requestsResetAt) {
          info.requestsRemaining = info.requestsLimit;
        }
      }
      if (p === "groq") {
        // When the Groq reset window expires, restore full estimate until next request header updates it
        if (
          info.requestsResetAt &&
          now >= info.requestsResetAt &&
          info.requestsLimit &&
          info.requestsRemaining !== null &&
          info.requestsRemaining < info.requestsLimit
        ) {
          info.requestsRemaining = info.requestsLimit;
          info.requestsResetAt = null;
        }
        if (info.requestsLimit && info.requestsRemaining !== null) {
          const pct = clampPct((info.requestsRemaining / info.requestsLimit) * 100);
          info.remainingPct = info.cooldownUntil > now ? 0 : pct;
          info.usedPct = clampPct(100 - info.remainingPct);
        }
      } else {
        const nextMid = getNextPacificMidnightMs(now);
        if (!info.requestsResetAt || (info.cooldownUntil <= now && info.requestsResetAt < now)) {
          info.requestsResetAt = nextMid;
        }
        const limit = info.requestsLimit || GEMINI_DEFAULT_RPD;
        const rem = Math.max(0, limit - info.requestsUsedToday);
        info.requestsLimit = limit;
        info.requestsRemaining = info.cooldownUntil > now ? 0 : rem;
        const pct = clampPct((info.requestsRemaining / limit) * 100);
        info.remainingPct = pct;
        info.usedPct = clampPct(100 - pct);
      }
      if (info.cooldownUntil > now) {
        info.status = "limited";
      } else if (info.status === "no_key") {
        info.status = "ready";
      }
      return info;
    };

    return {
      primaryProvider: s.aiPrimaryProvider || "groq",
      groq: syncConfig("groq", Boolean(s.groqApiKey?.trim())),
      gemini: syncConfig("gemini", Boolean(s.geminiApiKey?.trim())),
      updatedAt: now,
    };
  }

  private emitQuota(): void {
    this.saveQuotaFile();
    this.emit("quota", this.getQuotaSnapshot());
  }

  getProviderOrder(): { primary: AiProviderId; secondary: AiProviderId } {
    const pref = this.settingsStore.get().aiPrimaryProvider || "groq";
    const now = Date.now();
    const other: AiProviderId = pref === "groq" ? "gemini" : "groq";
    if (this.cooldownUntil[pref] > now && this.cooldownUntil[other] <= now) {
      return { primary: other, secondary: pref };
    }
    return { primary: pref, secondary: other };
  }

  private getKey(provider: AiProviderId): string {
    const s = this.settingsStore.get();
    return (provider === "groq" ? s.groqApiKey : s.geminiApiKey).trim();
  }

  async refreshQuotaStatus(): Promise<AiQuotaSnapshot> {
    this.rolloverIfNewDay();
    const groqKey = this.getKey("groq");
    const geminiKey = this.getKey("gemini");

    if (groqKey) {
      try {
        const models = await this.getGroqCandidateModels(groqKey);
        const targetModel = models[0] || GROQ_CHAT_MODELS[0];
        const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${groqKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: targetModel,
            messages: [{ role: "user", content: "ok" }],
            max_tokens: 1,
          }),
        });
        this.recordGroqHeaders(res, targetModel, false);
        if (!res.ok) {
          const txt = await res.text();
          if (isQuotaOrRateLimitError(res.status, txt)) {
            this.markProviderLimited("groq", res.headers.get("retry-after"), txt);
          } else {
            this.quotaState.groq.status = "error";
            this.quotaState.groq.lastError = `HTTP ${res.status}`;
          }
        }
      } catch (err: any) {
        this.quotaState.groq.status = "error";
        this.quotaState.groq.lastError = err?.message || "Network error";
      }
    }

    if (geminiKey) {
      try {
        const discovered = await this.discoverBestGeminiModel(geminiKey);
        if (discovered) {
          this.discoveredModel.gemini = discovered;
          this.quotaState.gemini.activeModel = discovered;
        }
        this.quotaState.gemini.requestsResetAt = getNextPacificMidnightMs();
        this.quotaState.gemini.requestsResetLabel = "Resets daily (midnight PT)";
        this.quotaState.gemini.lastUpdatedAt = Date.now();
        this.quotaState.gemini.status =
          this.quotaState.gemini.cooldownUntil > Date.now() ? "limited" : "ready";
        if (this.quotaState.gemini.status === "ready") {
          this.quotaState.gemini.lastError = undefined;
        }
      } catch (err: any) {
        this.quotaState.gemini.status = "error";
        this.quotaState.gemini.lastError = err?.message || "Network error";
      }
    }

    this.emitQuota();
    return this.getQuotaSnapshot();
  }

  private recordGroqHeaders(
    res: Response,
    model: string,
    countRequest: boolean
  ): void {
    this.rolloverIfNewDay();
    const now = Date.now();
    const q = this.quotaState.groq;
    q.configured = true;
    q.activeModel = model;
    q.lastUpdatedAt = now;
    if (countRequest) {
      q.requestsUsedToday += 1;
    }

    const limReq = parseInt(res.headers.get("x-ratelimit-limit-requests") || "", 10);
    const remReq = parseInt(res.headers.get("x-ratelimit-remaining-requests") || "", 10);
    const resetReqMs = parseDurationMs(res.headers.get("x-ratelimit-reset-requests"));
    const limTok = parseInt(res.headers.get("x-ratelimit-limit-tokens") || "", 10);
    const remTok = parseInt(res.headers.get("x-ratelimit-remaining-tokens") || "", 10);
    const resetTokMs = parseDurationMs(res.headers.get("x-ratelimit-reset-tokens"));

    if (!Number.isNaN(limReq) && limReq > 0) q.requestsLimit = limReq;
    if (!Number.isNaN(remReq) && remReq >= 0) q.requestsRemaining = remReq;
    if (resetReqMs !== null) {
      q.requestsResetAt = now + resetReqMs;
      q.requestsResetLabel = "Live Groq request window";
    }
    if (!Number.isNaN(limTok) && limTok > 0) q.tokensLimit = limTok;
    if (!Number.isNaN(remTok) && remTok >= 0) q.tokensRemaining = remTok;
    if (resetTokMs !== null) {
      q.tokensResetAt = now + resetTokMs;
    }
    if (!Number.isNaN(limReq) || !Number.isNaN(remReq)) {
      q.source = "headers";
    }
    if (res.ok) {
      q.status = "ready";
      q.lastError = undefined;
      q.cooldownUntil = 0;
    }
    if (q.requestsLimit && q.requestsRemaining !== null) {
      q.remainingPct = clampPct((q.requestsRemaining / q.requestsLimit) * 100);
      q.usedPct = clampPct(100 - q.remainingPct);
    }
  }

  private recordGeminiUsage(
    model: string,
    totalTokens: number
  ): void {
    this.rolloverIfNewDay();
    const now = Date.now();
    const q = this.quotaState.gemini;
    q.configured = true;
    q.activeModel = model;
    q.requestsUsedToday += 1;
    q.tokensUsedToday += Math.max(0, totalTokens);
    q.requestsLimit = q.requestsLimit || GEMINI_DEFAULT_RPD;
    q.requestsRemaining = Math.max(0, q.requestsLimit - q.requestsUsedToday);
    q.requestsResetAt = getNextPacificMidnightMs(now);
    q.requestsResetLabel = "Resets daily (midnight PT)";
    q.remainingPct = clampPct((q.requestsRemaining / q.requestsLimit) * 100);
    q.usedPct = clampPct(100 - q.remainingPct);
    q.status = "ready";
    q.cooldownUntil = 0;
    q.lastError = undefined;
    q.lastUpdatedAt = now;
    q.source = "estimated";
  }

  private markProviderLimited(
    provider: AiProviderId,
    retryAfterHeader: string | null,
    bodyText: string
  ): void {
    const now = Date.now();
    let delayMs = parseDurationMs(retryAfterHeader) ?? 60_000;
    const jsonRetry = bodyText.match(/"retryDelay"\s*:\s*"([^"]+)"/i);
    if (jsonRetry?.[1]) {
      delayMs = parseDurationMs(jsonRetry[1]) ?? delayMs;
    }
    const until = now + Math.max(5_000, delayMs);
    this.cooldownUntil[provider] = until;

    const q = this.quotaState[provider];
    q.status = "limited";
    q.cooldownUntil = until;
    q.lastUpdatedAt = now;
    q.remainingPct = 0;
    q.usedPct = 100;
    if (provider === "gemini" && bodyText.toLowerCase().includes("day")) {
      q.requestsResetAt = getNextPacificMidnightMs(now);
      q.requestsResetLabel = "Daily quota exhausted";
    } else {
      q.requestsResetAt = q.requestsResetAt && q.requestsResetAt > now ? q.requestsResetAt : until;
      q.requestsResetLabel = "Cooldown active";
    }
    q.lastError = "Quota / rate limit reached";
  }

  async handleInput(input: {
    prompt?: string;
    audioBase64?: string;
    audioMime?: string;
    source: "desktop" | "mobile";
  }): Promise<AiChatMessage> {
    if (this.busy) {
      return {
        id: `msg_${Date.now()}`,
        role: "assistant",
        source: input.source,
        inputMode: "text",
        text: "Still finishing your previous request...",
        ts: Date.now(),
      };
    }

    const rawPrompt = (input.prompt || "").trim();
    const hasAudio = Boolean(input.audioBase64 && input.audioBase64.length > 20);
    if (!rawPrompt && !hasAudio) {
      throw new Error("Empty assistant prompt");
    }

    const groqKey = this.getKey("groq");
    const geminiKey = this.getKey("gemini");
    if (!groqKey && !geminiKey) {
      const errMsg: AiChatMessage = {
        id: `msg_${Date.now()}`,
        role: "assistant",
        source: input.source,
        inputMode: "text",
        text: "Add your Groq API key and/or Gemini API key in Settings -> AI Keys to enable chat & voice commands.",
        ts: Date.now(),
      };
      this.pushMessage(errMsg);
      return errMsg;
    }

    this.busy = true;
    try {
      const userMsg: AiChatMessage = {
        id: `u_${Date.now()}`,
        role: "user",
        source: input.source,
        inputMode: hasAudio ? "voice" : "text",
        text: rawPrompt || "Voice command...",
        ts: Date.now(),
      };
      this.pushMessage(userMsg);

      const { primary, secondary } = this.getProviderOrder();
      const attemptOrder = [primary, secondary].filter((p) => Boolean(this.getKey(p)));

      let parsed: { reply: string; actions: AiActionDirective[] } | null = null;
      let providerUsed: AiProviderId = attemptOrder[0];
      let modelUsed = "";
      let failoverNotice: string | undefined;
      let transcriptText = rawPrompt;
      let lastErr = "";

      for (let idx = 0; idx < attemptOrder.length; idx++) {
        const provider = attemptOrder[idx];
        const key = this.getKey(provider);
        try {
          if (hasAudio && !transcriptText && provider === "groq") {
            transcriptText = await this.transcribeWithGroq(
              key,
              input.audioBase64!,
              input.audioMime || "audio/webm"
            );
            userMsg.text = transcriptText || "Voice command";
            this.emit("change", this.messages);
          }

          if (provider === "groq") {
            const promptToSend = transcriptText || "Execute the user's request.";
            const out = await this.chatWithGroq(key, promptToSend);
            modelUsed = out.model;
            parsed = parseAssistantJson(out.text);
          } else {
            const out = await this.chatWithGemini(
              key,
              transcriptText,
              !transcriptText && hasAudio ? input.audioBase64 : undefined,
              input.audioMime || "audio/webm"
            );
            modelUsed = out.model;
            parsed = parseAssistantJson(out.text);
          }

          providerUsed = provider;
          if (idx > 0) {
            const prevProv = attemptOrder[idx - 1];
            failoverNotice = `Switched to ${provider === "groq" ? "Groq" : "Gemini"} (${prevProv} quota/unavailable)`;
          }
          break;
        } catch (err: any) {
          lastErr = err?.message || String(err);
          this.emitQuota();
          if (idx === attemptOrder.length - 1) {
            throw new Error(lastErr);
          }
        }
      }

      const actionsExecuted: string[] = [];
      for (const act of parsed?.actions || []) {
        try {
          const outcome = await this.executeAction(act);
          if (outcome) actionsExecuted.push(outcome);
        } catch {
          // continue executing remaining actions
        }
      }

      const assistantMsg: AiChatMessage = {
        id: `a_${Date.now()}`,
        role: "assistant",
        source: input.source,
        inputMode: hasAudio ? "voice" : "text",
        text: parsed?.reply || "Done.",
        providerUsed,
        modelUsed,
        failoverNotice,
        actionsExecuted,
        ts: Date.now(),
      };
      this.pushMessage(assistantMsg);
      this.emitQuota();
      return assistantMsg;
    } catch (err) {
      const failMsg: AiChatMessage = {
        id: `err_${Date.now()}`,
        role: "assistant",
        source: input.source,
        inputMode: hasAudio ? "voice" : "text",
        text: `AI error: ${err instanceof Error ? err.message : String(err)}`,
        ts: Date.now(),
      };
      this.pushMessage(failMsg);
      this.emitQuota();
      return failMsg;
    } finally {
      this.busy = false;
    }
  }

  private pushMessage(msg: AiChatMessage): void {
    this.messages = [...this.messages.slice(-28), msg];
    this.emit("change", this.messages);
  }

  private async getGroqCandidateModels(apiKey: string): Promise<string[]> {
    const cached = this.discoveredModel.groq;
    const base = cached
      ? [cached, ...GROQ_CHAT_MODELS.filter((m) => m !== cached)]
      : [...GROQ_CHAT_MODELS];
    return base;
  }

  private async discoverBestGroqModel(apiKey: string): Promise<string | null> {
    try {
      const res = await fetch("https://api.groq.com/openai/v1/models", {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { data?: Array<{ id?: string }> };
      const ids = (json.data || []).map((d) => String(d.id || "")).filter(Boolean);
      const chatIds = ids.filter(
        (id) =>
          !id.includes("whisper") &&
          !id.includes("guard") &&
          !id.includes("orpheus") &&
          !id.includes("playai")
      );
      return chatIds[0] || ids[0] || null;
    } catch {
      return null;
    }
  }

  private async discoverBestGeminiModel(apiKey: string): Promise<string | null> {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
      );
      if (!res.ok) return null;
      const json = (await res.json()) as {
        models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
      };
      const usable = (json.models || [])
        .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
        .map((m) => String(m.name || "").replace(/^models\//, ""))
        .filter(
          (name) =>
            name &&
            !name.includes("-tts") &&
            !name.includes("-image") &&
            !name.includes("nano-banana") &&
            !name.includes("gemma")
        );
      for (const pref of GEMINI_CHAT_MODELS) {
        if (usable.includes(pref)) return pref;
      }
      const flash = usable.find((n) => n.includes("flash") && (n.includes("gemini-3") || n.includes("latest")));
      return flash || usable[0] || null;
    } catch {
      return null;
    }
  }

  private async transcribeWithGroq(
    apiKey: string,
    audioBase64: string,
    mimeType: string
  ): Promise<string> {
    const cleanMime = stripMimeParams(mimeType);
    const cleanB64 = audioBase64.replace(/^data:[^;]+;base64,/, "");
    const buf = Buffer.from(cleanB64, "base64");
    const ext = cleanMime.includes("ogg")
      ? "ogg"
      : cleanMime.includes("mp4") || cleanMime.includes("m4a")
      ? "m4a"
      : "webm";

    let lastErr: any = null;
    for (const model of GROQ_WHISPER_MODELS) {
      const form = new FormData();
      form.append("file", new Blob([buf], { type: cleanMime }), `voice.${ext}`);
      form.append("model", model);

      const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
      });
      if (res.ok) {
        const json = (await res.json()) as { text?: string };
        return (json.text || "").trim();
      }
      const txt = await res.text();
      const err: any = new Error(`Groq Whisper HTTP ${res.status}: ${txt.slice(0, 140)}`);
      err.isQuota = isQuotaOrRateLimitError(res.status, txt);
      if (err.isQuota) {
        this.markProviderLimited("groq", res.headers.get("retry-after"), txt);
        throw err;
      }
      if (isModelNotFoundError(res.status, txt)) {
        lastErr = err;
        continue;
      }
      throw err;
    }
    throw lastErr || new Error("Groq Whisper transcription failed");
  }

  private async chatWithGroq(
    apiKey: string,
    prompt: string
  ): Promise<{ text: string; model: string }> {
    const recent = this.messages.slice(-6).map((m) => ({
      role: m.role,
      content: m.text,
    }));

    let models = await this.getGroqCandidateModels(apiKey);
    let discoveredTried = false;
    let lastErr: any = null;

    for (let i = 0; i < models.length; i++) {
      const model = models[i];
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          max_tokens: 512,
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            ...recent.slice(0, -1),
            { role: "user", content: prompt },
          ],
        }),
      });

      this.recordGroqHeaders(res, model, res.ok);

      if (res.ok) {
        this.discoveredModel.groq = model;
        const json = (await res.json()) as any;
        const tok = Number(json?.usage?.total_tokens || 0);
        if (tok > 0) this.quotaState.groq.tokensUsedToday += tok;
        return {
          text: String(json.choices?.[0]?.message?.content || "{}"),
          model,
        };
      }

      const txt = await res.text();
      const err: any = new Error(`Groq HTTP ${res.status}: ${txt.slice(0, 160)}`);
      err.isQuota = isQuotaOrRateLimitError(res.status, txt);
      if (err.isQuota) {
        this.markProviderLimited("groq", res.headers.get("retry-after"), txt);
        throw err;
      }

      if (isModelNotFoundError(res.status, txt)) {
        lastErr = err;
        if (i === models.length - 1 && !discoveredTried) {
          discoveredTried = true;
          const extra = await this.discoverBestGroqModel(apiKey);
          if (extra && !models.includes(extra)) {
            models.push(extra);
          }
        }
        continue;
      }

      this.quotaState.groq.status = "error";
      this.quotaState.groq.lastError = `HTTP ${res.status}`;
      throw err;
    }

    this.quotaState.groq.status = "error";
    this.quotaState.groq.lastError = lastErr?.message || "Model unavailable";
    throw lastErr || new Error("No working Groq model available");
  }

  private async chatWithGemini(
    apiKey: string,
    prompt: string,
    audioBase64?: string,
    audioMime = "audio/webm"
  ): Promise<{ text: string; model: string }> {
    const cleanMime = stripMimeParams(audioMime);
    const parts: any[] = [];
    if (audioBase64) {
      parts.push({
        inlineData: {
          mimeType: cleanMime,
          data: audioBase64.replace(/^data:[^;]+;base64,/, ""),
        },
      });
      parts.push({
        text: "Listen to this voice command and respond in strict JSON as instructed.",
      });
    } else {
      parts.push({ text: prompt });
    }

    const cached = this.discoveredModel.gemini;
    const models = cached
      ? [cached, ...GEMINI_CHAT_MODELS.filter((m) => m !== cached)]
      : [...GEMINI_CHAT_MODELS];

    let discoveredTried = false;
    let lastErr: any = null;

    for (let i = 0; i < models.length; i++) {
      const model = models[i];
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: "user", parts }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: "application/json",
          },
        }),
      });

      if (res.ok) {
        this.discoveredModel.gemini = model;
        const json = (await res.json()) as any;
        const tok = Number(json?.usageMetadata?.totalTokenCount || 0);
        this.recordGeminiUsage(model, tok);
        return {
          text: String(json.candidates?.[0]?.content?.parts?.[0]?.text || "{}"),
          model,
        };
      }

      const txt = await res.text();
      const err: any = new Error(`Gemini HTTP ${res.status}: ${txt.slice(0, 160)}`);
      err.isQuota = isQuotaOrRateLimitError(res.status, txt);
      if (err.isQuota) {
        this.markProviderLimited("gemini", res.headers.get("retry-after"), txt);
        throw err;
      }

      if (isModelNotFoundError(res.status, txt)) {
        lastErr = err;
        if (i === models.length - 1 && !discoveredTried) {
          discoveredTried = true;
          const extra = await this.discoverBestGeminiModel(apiKey);
          if (extra && !models.includes(extra)) {
            models.push(extra);
          }
        }
        continue;
      }

      this.quotaState.gemini.status = "error";
      this.quotaState.gemini.lastError = `HTTP ${res.status}`;
      throw err;
    }

    this.quotaState.gemini.status = "error";
    this.quotaState.gemini.lastError = lastErr?.message || "Model unavailable";
    throw lastErr || new Error("No working Gemini model available");
  }
}
