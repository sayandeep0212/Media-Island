import type { MediaSession } from "./protocol";

const AD_TITLE_PATTERNS = [
  /^advertisement$/i,
  /^sponsored(\s+content)?$/i,
  /^ad\s*[\u2022·|-]/i,
  /^spotify\s+free$/i,
];

const GENERIC_BROWSER_TITLES = new Set([
  "youtube",
  "youtube music",
  "spotify",
  "spotify – web player",
  "soundcloud",
  "twitch",
  "apple music",
  "tidal",
  "deezer",
  "amazon music",
  "new tab",
  "audio playing",
  "",
]);

const APP_ID_FRIENDLY_MAP: Record<string, string> = {
  "chrome": "Google Chrome",
  "msedge": "Microsoft Edge",
  "firefox": "Mozilla Firefox",
  "brave": "Brave",
  "opera": "Opera",
  "arc": "Arc",
  "spotify": "Spotify",
  "vlc": "VLC Media Player",
  "foobar2000": "foobar2000",
  "mpc-hc64": "MPC-HC",
  "mpc-be64": "MPC-BE",
  "applemusic": "Apple Music",
  "amazon music": "Amazon Music",
  "tidal": "TIDAL",
  "deezer": "Deezer",
  "zunevideo": "Windows Media Player",
  "zunemusic": "Media Player",
};

export function normalizeAppKey(appId: string, appName?: string): string {
  const base = (appName || appId || "").toLowerCase().trim();
  const exeTrimmed = base.replace(/\.exe$/i, "");
  const segments = exeTrimmed.split(/[\\/!]/).filter(Boolean);
  return (segments[segments.length - 1] || exeTrimmed || "unknown").toLowerCase();
}

export function resolveFriendlyAppName(appId: string, rawAppName: string): string {
  const key = normalizeAppKey(appId, rawAppName);
  for (const [pattern, friendly] of Object.entries(APP_ID_FRIENDLY_MAP)) {
    if (key.includes(pattern)) return friendly;
  }
  return rawAppName && rawAppName !== appId ? rawAppName : key;
}

export function detectAdSession(session: Pick<MediaSession, "title" | "artist" | "durationSec" | "isAd">): boolean {
  if (session.isAd) return true;
  const title = session.title.trim();
  if (AD_TITLE_PATTERNS.some((re) => re.test(title))) return true;
  if (
    session.artist.trim() === "" &&
    title.toLowerCase().includes("advertisement")
  ) {
    return true;
  }
  if (
    session.durationSec > 0 &&
    session.durationSec <= 32 &&
    /^spotify$/i.test(title)
  ) {
    return true;
  }
  return false;
}

export function cleanGenericSession(session: MediaSession): MediaSession {
  const normalizedName = resolveFriendlyAppName(session.appId, session.appName);
  const rawTitle = session.title.trim();
  const isGeneric = GENERIC_BROWSER_TITLES.has(rawTitle.toLowerCase());
  const title = isGeneric
    ? `${normalizedName} (${session.playing ? "Playing" : "Paused"})`
    : rawTitle;
  const artist = session.artist.trim() || normalizedName;
  const isAd = detectAdSession({
    title: rawTitle,
    artist: session.artist,
    durationSec: session.durationSec,
    isAd: session.isAd,
  });

  return {
    ...session,
    appName: normalizedName,
    title,
    artist,
    isAd,
  };
}

export interface RankingOptions {
  pinnedSessionId?: string | null;
  priorityApps?: string[];
  ignoredApps?: string[];
  recentActivityMap?: Record<string, number>;
}

export function isIgnoredSession(session: MediaSession, ignoredApps: string[]): boolean {
  if (!ignoredApps.length) return false;
  const appIdLower = session.appId.toLowerCase();
  const appKey = normalizeAppKey(session.appId, session.appName);
  return ignoredApps.some((ignored) => {
    const target = ignored.toLowerCase().trim();
    if (!target) return false;
    return (
      appIdLower === target ||
      appIdLower.includes(target) ||
      appKey === target ||
      session.appName.toLowerCase() === target
    );
  });
}

export function rankMediaSessions(
  sessions: MediaSession[],
  options: RankingOptions = {}
): {
  ordered: MediaSession[];
  active: MediaSession | null;
} {
  const ignored = options.ignoredApps ?? [];
  const priorityApps = (options.priorityApps ?? []).map((p) => p.toLowerCase().trim());
  const recentMap = options.recentActivityMap ?? {};

  const visible = sessions
    .filter((s) => !isIgnoredSession(s, ignored))
    .map(cleanGenericSession);

  if (visible.length === 0) {
    return { ordered: [], active: null };
  }

  const getPriorityScore = (s: MediaSession): number => {
    const appIdLower = s.appId.toLowerCase();
    const key = normalizeAppKey(s.appId, s.appName);
    const idx = priorityApps.findIndex(
      (p) => p === key || p === appIdLower || appIdLower.includes(p)
    );
    return idx === -1 ? 999 : idx;
  };

  const sorted = [...visible].sort((a, b) => {
    // 1. User pinned source chip takes precedence if alive and not ignored
    if (options.pinnedSessionId) {
      if (a.sessionId === options.pinnedSessionId && b.sessionId !== options.pinnedSessionId) {
        return -1;
      }
      if (b.sessionId === options.pinnedSessionId && a.sessionId !== options.pinnedSessionId) {
        return 1;
      }
    }

    // 2. Currently playing beats paused/stopped
    if (a.playing !== b.playing) {
      return a.playing ? -1 : 1;
    }

    // 3. Explicit priority list order (lower index wins)
    const pa = getPriorityScore(a);
    const pb = getPriorityScore(b);
    if (pa !== pb) {
      return pa - pb;
    }

    // 4. Most recently active
    const ra = recentMap[a.sessionId] ?? a.lastUpdatedMs ?? 0;
    const rb = recentMap[b.sessionId] ?? b.lastUpdatedMs ?? 0;
    if (ra !== rb) {
      return rb - ra;
    }

    return a.appName.localeCompare(b.appName);
  });

  return {
    ordered: sorted,
    active: sorted[0] ?? null,
  };
}

/**
 * Computes smoothly interpolated playback position between GSMTC timeline updates.
 * Handles live streams and paused states cleanly without drifting beyond duration.
 */
export function interpolatePlaybackPosition(
  session: Pick<MediaSession, "positionSec" | "durationSec" | "playing" | "isLive" | "lastUpdatedMs">,
  nowMs: number = Date.now()
): number {
  if (!session.playing || session.isLive || session.lastUpdatedMs <= 0) {
    return clampPosition(session.positionSec, session.durationSec, session.isLive);
  }
  const elapsedSec = Math.max(0, (nowMs - session.lastUpdatedMs) / 1000);
  // Guard against clock skew or stale metadata (> 15 minutes without update)
  const boundedElapsed = Math.min(elapsedSec, 900);
  return clampPosition(
    session.positionSec + boundedElapsed,
    session.durationSec,
    session.isLive
  );
}

function clampPosition(pos: number, duration: number, isLive: boolean): number {
  if (!Number.isFinite(pos) || pos < 0) return 0;
  if (!isLive && duration > 0 && pos > duration) return duration;
  return pos;
}
