import { EventEmitter } from "events";
import type { SettingsStore } from "../settings";

export type AiProviderId = "groq" | "gemini";

export interface AiActionDirective {
  type: "open_app" | "media_control" | "system_control" | "timer_action" | "create_note" | "capture_screenshot";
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
  failoverNotice?: string;
  actionsExecuted?: string[];
  ts: number;
}

export type ActionExecutorFn = (action: AiActionDirective) => Promise<string>;

const SYSTEM_PROMPT = `You are Media Island Assistant running on the user's Windows PC.
Respond ONLY as strict JSON with keys:
{
  "reply": "concise helpful answer (max 3 sentences unless asked for detail)",
  "actions": [
    // Zero or more PC actions requested by the user:
    // { "type": "open_app", "target": "spotify|chrome|vscode|whatsapp|telegram|terminal|calculator|files|notepad|settings|https://..." }
    // { "type": "media_control", "action": "play|pause|playpause|next|prev|stop" }
    // { "type": "system_control", "action": "set_volume|mute|unmute|lock|sleep|restart|shutdown|toggle_glow|blackout|switch_module", "value": ... }
    // { "type": "capture_screenshot" }
    // { "type": "timer_action", "action": "start_pomodoro|pause_pomodoro|add_water", "value": minutes }
    // { "type": "create_note", "title": "...", "body": "..." }
  ]
}
If the user only asks a question (no PC action needed), set "actions": [] and give a clear, concise answer.`;

export function isQuotaOrRateLimitError(status: number, bodyText: string): boolean {
  if (status === 429 || status === 402) return true;
  const lower = bodyText.toLowerCase();
  if (
    status === 403 &&
    (lower.includes("quota") || lower.includes("rate") || lower.includes("exceeded") || lower.includes("limit"))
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

export function parseAssistantJson(rawText: string): { reply: string; actions: AiActionDirective[] } {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    const obj = JSON.parse(cleaned) as { reply?: unknown; actions?: unknown };
    const reply =
      typeof obj.reply === "string" && obj.reply.trim()
        ? obj.reply.trim()
        : "Done.";
    const actions = Array.isArray(obj.actions)
      ? (obj.actions.filter((a) => a && typeof a === "object" && typeof (a as any).type === "string") as AiActionDirective[])
      : [];
    return { reply, actions };
  } catch {
    return { reply: rawText.trim() || "No response.", actions: [] };
  }
}

export class AiAssistantService extends EventEmitter {
  private messages: AiChatMessage[] = [];
  private busy = false;
  private cooldownUntil: Record<AiProviderId, number> = { groq: 0, gemini: 0 };

  constructor(
    private readonly settingsStore: SettingsStore,
    private readonly executeAction: ActionExecutorFn
  ) {
    super();
  }

  getHistory(): AiChatMessage[] {
    return this.messages;
  }

  clearHistory(): AiChatMessage[] {
    this.messages = [];
    this.emit("change", this.messages);
    return this.messages;
  }

  getProviderOrder(): { primary: AiProviderId; secondary: AiProviderId } {
    const pref = this.settingsStore.get().aiPrimaryProvider || "groq";
    const now = Date.now();
    const other: AiProviderId = pref === "groq" ? "gemini" : "groq";
    // If primary recently hit quota within 60s and alternate isn't cooled down, start with alternate cleanly
    if (this.cooldownUntil[pref] > now && this.cooldownUntil[other] <= now) {
      return { primary: other, secondary: pref };
    }
    return { primary: pref, secondary: other };
  }

  private getKey(provider: AiProviderId): string {
    const s = this.settingsStore.get();
    return (provider === "groq" ? s.groqApiKey : s.geminiApiKey).trim();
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
            const raw = await this.chatWithGroq(key, promptToSend);
            parsed = parseAssistantJson(raw);
          } else {
            const raw = await this.chatWithGemini(
              key,
              transcriptText,
              !transcriptText && hasAudio ? input.audioBase64 : undefined,
              input.audioMime || "audio/webm"
            );
            parsed = parseAssistantJson(raw);
          }

          providerUsed = provider;
          if (idx > 0) {
            const prevProv = attemptOrder[idx - 1];
            failoverNotice = `Switched to ${provider === "groq" ? "Groq" : "Gemini"} (${prevProv} quota/unavailable)`;
          }
          break;
        } catch (err: any) {
          lastErr = err?.message || String(err);
          const isQuota = Boolean(err?.isQuota);
          if (isQuota) {
            this.cooldownUntil[provider] = Date.now() + 60_000;
          }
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
        failoverNotice,
        actionsExecuted,
        ts: Date.now(),
      };
      this.pushMessage(assistantMsg);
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
      return failMsg;
    } finally {
      this.busy = false;
    }
  }

  private pushMessage(msg: AiChatMessage): void {
    this.messages = [...this.messages.slice(-28), msg];
    this.emit("change", this.messages);
  }

  private async transcribeWithGroq(
    apiKey: string,
    audioBase64: string,
    mimeType: string
  ): Promise<string> {
    const cleanB64 = audioBase64.replace(/^data:[^;]+;base64,/, "");
    const buf = Buffer.from(cleanB64, "base64");
    const ext = mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "m4a" : "webm";
    const form = new FormData();
    form.append("file", new Blob([buf], { type: mimeType }), `voice.${ext}`);
    form.append("model", "whisper-large-v3-turbo");

    const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
    });
    if (!res.ok) {
      const txt = await res.text();
      const err: any = new Error(`Groq Whisper HTTP ${res.status}: ${txt.slice(0, 140)}`);
      err.isQuota = isQuotaOrRateLimitError(res.status, txt);
      throw err;
    }
    const json = (await res.json()) as { text?: string };
    return (json.text || "").trim();
  }

  private async chatWithGroq(apiKey: string, prompt: string): Promise<string> {
    const recent = this.messages.slice(-6).map((m) => ({
      role: m.role,
      content: m.text,
    }));

    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile",
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          ...recent.slice(0, -1),
          { role: "user", content: prompt },
        ],
      }),
    });

    if (!res.ok) {
      const txt = await res.text();
      const err: any = new Error(`Groq HTTP ${res.status}: ${txt.slice(0, 160)}`);
      err.isQuota = isQuotaOrRateLimitError(res.status, txt);
      throw err;
    }
    const json = (await res.json()) as any;
    return String(json.choices?.[0]?.message?.content || "{}");
  }

  private async chatWithGemini(
    apiKey: string,
    prompt: string,
    audioBase64?: string,
    audioMime = "audio/webm"
  ): Promise<string> {
    const parts: any[] = [];
    if (audioBase64) {
      parts.push({
        inlineData: {
          mimeType: audioMime,
          data: audioBase64.replace(/^data:[^;]+;base64,/, ""),
        },
      });
      parts.push({
        text: "Listen to this voice command and respond in strict JSON as instructed.",
      });
    } else {
      parts.push({ text: prompt });
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
      apiKey
    )}`;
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

    if (!res.ok) {
      const txt = await res.text();
      const err: any = new Error(`Gemini HTTP ${res.status}: ${txt.slice(0, 160)}`);
      err.isQuota = isQuotaOrRateLimitError(res.status, txt);
      throw err;
    }
    const json = (await res.json()) as any;
    return String(json.candidates?.[0]?.content?.parts?.[0]?.text || "{}");
  }
}
