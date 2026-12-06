export interface ProviderQuotaLike {
  provider: "groq" | "gemini";
  configured: boolean;
  status: "ready" | "limited" | "no_key" | "error";
  activeModel?: string;
  requestsLimit: number | null;
  requestsRemaining: number | null;
  requestsUsedToday: number;
  requestsResetAt: number | null;
  requestsResetLabel?: string;
  tokensLimit: number | null;
  tokensRemaining: number | null;
  tokensUsedToday: number;
  tokensResetAt: number | null;
  remainingPct: number | null;
  usedPct: number | null;
  cooldownUntil: number;
  lastUpdatedAt: number;
  lastError?: string;
  source?: string;
}

export function formatResetCountdown(
  resetAt: number | null | undefined,
  nowMs = Date.now()
): string {
  if (!resetAt) return "Awaiting request";
  const diffMs = resetAt - nowMs;
  if (diffMs <= 1000) return "Resets now";
  const totalSec = Math.ceil(diffMs / 1000);
  if (totalSec < 60) return `Resets in ${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins < 60) return `Resets in ${mins}m ${secs}s`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  const clock = new Date(resetAt).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
  return `Resets in ${hrs}h ${remMins}m (${clock})`;
}

export function computeQuotaView(
  info: ProviderQuotaLike | null | undefined,
  label: string,
  nowMs = Date.now()
): {
  label: string;
  configured: boolean;
  isLimited: boolean;
  remainingPct: number;
  usedPct: number;
  reqText: string;
  tokText: string;
  resetText: string;
  model: string;
  statusText: string;
} {
  if (!info || !info.configured) {
    return {
      label,
      configured: false,
      isLimited: false,
      remainingPct: 0,
      usedPct: 0,
      reqText: "No key",
      tokText: "",
      resetText: "Add key in Settings",
      model: "",
      statusText: "Not configured",
    };
  }

  const inCooldown = info.cooldownUntil > nowMs;
  let remPct = info.remainingPct ?? 100;
  let remReq = info.requestsRemaining;

  // Live local adjustment when Groq window has elapsed in real time before next poll
  if (
    info.provider === "groq" &&
    !inCooldown &&
    info.requestsResetAt &&
    nowMs >= info.requestsResetAt &&
    info.requestsLimit
  ) {
    remReq = info.requestsLimit;
    remPct = 100;
  }

  if (inCooldown) {
    remPct = 0;
  }
  remPct = Math.max(0, Math.min(100, Math.round(remPct * 10) / 10));
  const usedPct = Math.max(0, Math.min(100, Math.round((100 - remPct) * 10) / 10));

  const reqText =
    info.requestsLimit !== null && remReq !== null
      ? `${remReq}/${info.requestsLimit} reqs left`
      : `${info.requestsUsedToday} reqs today`;

  const tokText =
    info.tokensLimit !== null && info.tokensRemaining !== null
      ? `${info.tokensRemaining.toLocaleString()}/${info.tokensLimit.toLocaleString()} TPM`
      : info.tokensUsedToday > 0
      ? `${info.tokensUsedToday.toLocaleString()} tok today`
      : "";

  const resetTarget =
    inCooldown && info.cooldownUntil > nowMs
      ? info.cooldownUntil
      : info.requestsResetAt;

  const resetText = formatResetCountdown(resetTarget, nowMs);
  const statusText = inCooldown
    ? "Cooldown"
    : info.status === "error"
    ? info.lastError || "Check error"
    : "Ready";

  return {
    label,
    configured: true,
    isLimited: inCooldown,
    remainingPct: remPct,
    usedPct,
    reqText,
    tokText,
    resetText,
    model: info.activeModel || "",
    statusText,
  };
}
