import { app } from "electron";
import fs from "fs";
import path from "path";
import type { PinnedApp } from "../shared/protocol";

const iconCache = new Map<string, string>();

function expandEnvAndCandidates(rawTarget: string, id: string, name: string): string[] {
  const localAppData = process.env.LOCALAPPDATA || "";
  const appData = process.env.APPDATA || "";
  const programFiles = process.env["ProgramFiles"] || "C:\\Program Files";
  const programFilesX86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const sysRoot = process.env.SystemRoot || "C:\\Windows";
  const userProfile = process.env.USERPROFILE || "";

  const candidates: string[] = [];
  const t = rawTarget.trim().replace(/^"(.*)"$/, "$1");
  if (t && fs.existsSync(t)) candidates.push(t);

  const key = `${id} ${name} ${t}`.toLowerCase();

  if (key.includes("chrome")) {
    candidates.push(
      path.join(programFiles, "Google\\Chrome\\Application\\chrome.exe"),
      path.join(programFilesX86, "Google\\Chrome\\Application\\chrome.exe"),
      path.join(localAppData, "Google\\Chrome\\Application\\chrome.exe")
    );
  }
  if (key.includes("msedge") || key.includes("edge")) {
    candidates.push(
      path.join(programFilesX86, "Microsoft\\Edge\\Application\\msedge.exe"),
      path.join(programFiles, "Microsoft\\Edge\\Application\\msedge.exe")
    );
  }
  if (key.includes("spotify")) {
    candidates.push(
      path.join(appData, "Spotify\\Spotify.exe"),
      path.join(localAppData, "Microsoft\\WindowsApps\\Spotify.exe")
    );
  }
  if (key.includes("vscode") || key.includes("vs code") || key.includes("code.exe")) {
    candidates.push(
      path.join(localAppData, "Programs\\Microsoft VS Code\\Code.exe"),
      path.join(programFiles, "Microsoft VS Code\\Code.exe")
    );
  }
  if (key.includes("telegram")) {
    candidates.push(
      path.join(appData, "Telegram Desktop\\Telegram.exe"),
      path.join(localAppData, "Telegram Desktop\\Telegram.exe")
    );
  }
  if (key.includes("whatsapp")) {
    candidates.push(path.join(localAppData, "WhatsApp\\WhatsApp.exe"));
  }
  if (key.includes("discord")) {
    candidates.push(path.join(localAppData, "Discord\\app-1.0.9001\\Discord.exe"), path.join(localAppData, "Discord\\Update.exe"));
  }
  if (key.includes("calc")) {
    candidates.push(path.join(sysRoot, "System32\\calc.exe"));
  }
  if (key.includes("notepad")) {
    candidates.push(path.join(sysRoot, "System32\\notepad.exe"));
  }
  if (key.includes("explorer") || key.includes("files")) {
    candidates.push(path.join(sysRoot, "explorer.exe"));
  }
  if (key.includes("terminal") || key.includes("wt.exe") || key.includes("cmd")) {
    candidates.push(
      path.join(localAppData, "Microsoft\\WindowsApps\\wt.exe"),
      path.join(sysRoot, "System32\\cmd.exe"),
      path.join(sysRoot, "System32\\WindowsPowerShell\\v1.0\\powershell.exe")
    );
  }
  if (key.includes("settings") || key.includes("ms-settings")) {
    candidates.push(path.join(sysRoot, "System32\\control.exe"));
  }
  if (userProfile && t.startsWith("~")) {
    candidates.push(path.join(userProfile, t.slice(1)));
  }

  return candidates;
}

export async function resolvePinnedAppIcons(
  pinnedApps: PinnedApp[]
): Promise<Record<string, string>> {
  const result: Record<string, string> = {};

  for (const item of pinnedApps) {
    if (item.iconDataUrl) {
      result[item.id] = item.iconDataUrl;
      continue;
    }
    const cacheKey = `${item.id}:${item.target}`;
    if (iconCache.has(cacheKey)) {
      const cached = iconCache.get(cacheKey)!;
      if (cached) result[item.id] = cached;
      continue;
    }

    const candidates = expandEnvAndCandidates(item.target, item.id, item.name);
    let dataUrl = "";
    for (const candidate of candidates) {
      if (!candidate || !fs.existsSync(candidate)) continue;
      try {
        const img = await app.getFileIcon(candidate, { size: "large" });
        if (!img.isEmpty()) {
          dataUrl = img.toDataURL();
          break;
        }
      } catch {
        // try next candidate
      }
    }
    iconCache.set(cacheKey, dataUrl);
    if (dataUrl) result[item.id] = dataUrl;
  }

  return result;
}
