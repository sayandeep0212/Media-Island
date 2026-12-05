import fs from "fs";
import os from "os";
import path from "path";
import {
  parseClaudeJsonlContent,
  parseCodexJsonlContent,
  type AiSessionUsage,
} from "../../shared/ai-parsers";
import type { SettingsStore } from "../settings";

export interface AiUsageDashboardSummary {
  todayCostUsd: number;
  monthCostUsd: number;
  monthlyBudgetUsd: number;
  todayTokens: number;
  monthTokens: number;
  sessionsCount: number;
  hourlyActivity: number[]; // length 24
  byModel: Array<{ model: string; costUsd: number; totalTokens: number }>;
  recentSessions: AiSessionUsage[];
  sourcesFound: { codex: boolean; claude: boolean };
  scannedAt: number;
}

const MAX_SCAN_FILES = 160;

function collectJsonlFiles(rootDir: string, maxFiles: number): string[] {
  if (!fs.existsSync(rootDir)) return [];
  const collected: Array<{ file: string; mtime: number }> = [];

  const walk = (dir: string, depth: number) => {
    if (depth > 5 || collected.length >= maxFiles * 2) return;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(full, depth + 1);
      } else if (e.isFile() && e.name.endsWith(".jsonl")) {
        try {
          const stat = fs.statSync(full);
          collected.push({ file: full, mtime: stat.mtimeMs });
        } catch {
          // ignore
        }
      }
    }
  };

  walk(rootDir, 0);
  collected.sort((a, b) => b.mtime - a.mtime);
  return collected.slice(0, maxFiles).map((c) => c.file);
}

export class AiUsageService {
  private lastCache: AiUsageDashboardSummary | null = null;
  private lastScanAt = 0;

  constructor(private readonly settingsStore: SettingsStore) {}

  async getSummary(force = false): Promise<AiUsageDashboardSummary> {
    if (!force && this.lastCache && Date.now() - this.lastScanAt < 60_000) {
      return {
        ...this.lastCache,
        monthlyBudgetUsd: this.settingsStore.get().aiMonthlyBudgetUsd,
      };
    }

    const home = os.homedir();
    const codexDir = path.join(home, ".codex", "sessions");
    const claudeDir = path.join(home, ".claude", "projects");

    const codexFiles = collectJsonlFiles(codexDir, MAX_SCAN_FILES);
    const claudeFiles = collectJsonlFiles(claudeDir, MAX_SCAN_FILES);

    const parsedMap = new Map<string, AiSessionUsage>();

    for (const file of codexFiles) {
      try {
        const content = await fs.promises.readFile(file, "utf8");
        const usage = parseCodexJsonlContent(content, path.basename(file, ".jsonl"));
        if (usage) parsedMap.set(`codex:${usage.sessionId}`, usage);
      } catch {
        // skip
      }
    }

    for (const file of claudeFiles) {
      try {
        const content = await fs.promises.readFile(file, "utf8");
        const usage = parseClaudeJsonlContent(content, path.basename(file, ".jsonl"));
        if (!usage) continue;
        const key = `claude:${usage.sessionId}`;
        const prev = parsedMap.get(key);
        if (!prev || usage.totalTokens > prev.totalTokens) {
          parsedMap.set(key, usage);
        }
      } catch {
        // skip
      }
    }

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    let todayCostUsd = 0;
    let monthCostUsd = 0;
    let todayTokens = 0;
    let monthTokens = 0;
    const hourlyActivity = new Array<number>(24).fill(0);
    const byModelMap = new Map<string, { costUsd: number; totalTokens: number }>();

    const allSessions = Array.from(parsedMap.values()).sort(
      (a, b) => b.lastActiveAt - a.lastActiveAt
    );

    for (const s of allSessions) {
      if (s.lastActiveAt >= startOfToday) {
        todayCostUsd += s.estimatedCostUsd;
        todayTokens += s.totalTokens;
        for (let h = 0; h < 24; h++) {
          hourlyActivity[h] += s.hourlyBuckets[h] || 0;
        }
      }
      if (s.lastActiveAt >= startOfMonth) {
        monthCostUsd += s.estimatedCostUsd;
        monthTokens += s.totalTokens;
        const entry = byModelMap.get(s.model) ?? { costUsd: 0, totalTokens: 0 };
        entry.costUsd += s.estimatedCostUsd;
        entry.totalTokens += s.totalTokens;
        byModelMap.set(s.model, entry);
      }
    }

    const summary: AiUsageDashboardSummary = {
      todayCostUsd: Number(todayCostUsd.toFixed(4)),
      monthCostUsd: Number(monthCostUsd.toFixed(4)),
      monthlyBudgetUsd: this.settingsStore.get().aiMonthlyBudgetUsd,
      todayTokens,
      monthTokens,
      sessionsCount: allSessions.length,
      hourlyActivity,
      byModel: Array.from(byModelMap.entries())
        .map(([model, v]) => ({
          model,
          costUsd: Number(v.costUsd.toFixed(4)),
          totalTokens: v.totalTokens,
        }))
        .sort((a, b) => b.costUsd - a.costUsd),
      recentSessions: allSessions.slice(0, 10),
      sourcesFound: {
        codex: fs.existsSync(codexDir),
        claude: fs.existsSync(claudeDir),
      },
      scannedAt: Date.now(),
    };

    this.lastCache = summary;
    this.lastScanAt = Date.now();
    return summary;
  }
}
