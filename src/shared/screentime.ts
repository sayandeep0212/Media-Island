export interface DailyScreenTimeData {
  dateKey: string; // YYYY-MM-DD
  totalSec: number;
  apps: Record<string, number>;
}

export interface ScreenTimeSummary {
  todayTotalSec: number;
  limitSec: number;
  overLimit: boolean;
  topApps: Array<{ app: string; seconds: number; pct: number }>;
  sevenDaySeries: Array<{ dateKey: string; label: string; seconds: number }>;
}

export function localDateKey(tsMs: number = Date.now()): string {
  const d = new Date(tsMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function cleanExeLabel(rawExe: string): string {
  const clean = rawExe.trim().replace(/\.exe$/i, "");
  if (!clean) return "Unknown";
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export function buildScreenTimeSummary(
  daysMap: Record<string, DailyScreenTimeData>,
  limitMin: number,
  nowMs: number = Date.now()
): ScreenTimeSummary {
  const todayKey = localDateKey(nowMs);
  const today = daysMap[todayKey] ?? { dateKey: todayKey, totalSec: 0, apps: {} };
  const total = Math.max(0, today.totalSec);

  const topApps = Object.entries(today.apps)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([app, seconds]) => ({
      app,
      seconds,
      pct: total > 0 ? Math.round((seconds / total) * 100) : 0,
    }));

  const sevenDaySeries: ScreenTimeSummary["sevenDaySeries"] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(nowMs - i * 86_400_000);
    const key = localDateKey(d.getTime());
    const label = d.toLocaleDateString("en-US", { weekday: "short" });
    sevenDaySeries.push({
      dateKey: key,
      label,
      seconds: daysMap[key]?.totalSec ?? 0,
    });
  }

  const limitSec = limitMin * 60;
  return {
    todayTotalSec: total,
    limitSec,
    overLimit: total >= limitSec,
    topApps,
    sevenDaySeries,
  };
}
