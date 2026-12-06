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
  if (!resetAt || !Number.isFinite(resetAt)) return "Awaiting request";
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

  const cooldownUntil = Number(info.cooldownUntil ?? 0);
  const inCooldown = Number.isFinite(cooldownUntil) && cooldownUntil > nowMs;
  const reqLimit =
    typeof info.requestsLimit === "number" && Number.isFinite(info.requestsLimit)
      ? info.requestsLimit
      : null;
  let remReq =
    typeof info.requestsRemaining === "number" && Number.isFinite(info.requestsRemaining)
      ? info.requestsRemaining
      : null;
  const reqUsedToday = Number(info.requestsUsedToday ?? 0) || 0;
  const tokLimit =
    typeof info.tokensLimit === "number" && Number.isFinite(info.tokensLimit)
      ? info.tokensLimit
      : null;
  const tokRemaining =
    typeof info.tokensRemaining === "number" && Number.isFinite(info.tokensRemaining)
      ? info.tokensRemaining
      : null;
  const tokUsedToday = Number(info.tokensUsedToday ?? 0) || 0;
  const reqResetAt =
    typeof info.requestsResetAt === "number" && Number.isFinite(info.requestsResetAt)
      ? info.requestsResetAt
      : null;

  let remPct =
    typeof info.remainingPct === "number" && Number.isFinite(info.remainingPct)
      ? info.remainingPct
      : 100;

  // Live local adjustment when Groq window has elapsed in real time before next poll
  if (
    info.provider === "groq" &&
    !inCooldown &&
    reqResetAt !== null &&
    nowMs >= reqResetAt &&
    reqLimit !== null
  ) {
    remReq = reqLimit;
    remPct = 100;
  }

  if (inCooldown) {
    remPct = 0;
  }
  remPct = Math.max(0, Math.min(100, Math.round(remPct * 10) / 10));
  const usedPct = Math.max(0, Math.min(100, Math.round((100 - remPct) * 10) / 10));

  const reqText =
    reqLimit !== null && remReq !== null
      ? `${remReq}/${reqLimit} reqs left`
      : `${reqUsedToday} reqs today`;

  const tokText =
    tokLimit !== null && tokRemaining !== null
      ? `${tokRemaining.toLocaleString()}/${tokLimit.toLocaleString()} TPM`
      : tokUsedToday > 0
      ? `${tokUsedToday.toLocaleString()} tok today`
      : "";

  const resetTarget =
    inCooldown && cooldownUntil > nowMs
      ? cooldownUntil
      : reqResetAt;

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
