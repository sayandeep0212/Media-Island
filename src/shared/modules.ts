import type { ModuleId } from "./protocol";

export interface IslandModuleManifest {
  id: ModuleId;
  name: string;
  shortName: string;
  icon: string;
  defaultShortcut: string;
  defaultEnabled: boolean;
  supportsCompactActivity?: boolean;
  description: string;
}

export const MODULE_MANIFESTS: IslandModuleManifest[] = [
  {
    id: "home",
    name: "Home",
    shortName: "Home",
    icon: "LayoutGrid",
    defaultShortcut: "Alt+1",
    defaultEnabled: true,
    description: "Overview dashboard with live widget cards and quick capture",
  },
  {
    id: "media",
    name: "Media",
    shortName: "Media",
    icon: "Music2",
    defaultShortcut: "Alt+2",
    defaultEnabled: true,
    supportsCompactActivity: true,
    description: "Multi-source playback, timeline scrub, vinyl & live audio FFT",
  },
  {
    id: "system",
    name: "System",
    shortName: "System",
    icon: "Cpu",
    defaultShortcut: "Alt+3",
    defaultEnabled: true,
    description: "CPU/RAM/Disk sparklines, network speed, battery & audio output",
  },
  {
    id: "notes",
    name: "Notes",
    shortName: "Notes",
    icon: "StickyNote",
    defaultShortcut: "Alt+4",
    defaultEnabled: true,
    description: "Local searchable markdown notes with autosave & phone sync",
  },
  {
    id: "timers",
    name: "Timers",
    shortName: "Timers",
    icon: "Timer",
    defaultShortcut: "Alt+5",
    defaultEnabled: true,
    supportsCompactActivity: true,
    description: "Pomodoro focus cycles, countdown, stopwatch & water tracker",
  },
  {
    id: "clipboard",
    name: "Clipboard",
    shortName: "Clips",
    icon: "ClipboardList",
    defaultShortcut: "Alt+6",
    defaultEnabled: true,
    description: "Encrypted local history for text, links, images & files",
  },
  {
    id: "shelf",
    name: "File Shelf",
    shortName: "Shelf",
    icon: "FolderInput",
    defaultShortcut: "Alt+7",
    defaultEnabled: true,
    description: "Drag-and-drop temporary shelves with drag-out to any app",
  },
  {
    id: "weather",
    name: "Weather",
    shortName: "Weather",
    icon: "CloudSun",
    defaultShortcut: "Alt+8",
    defaultEnabled: true,
    description: "Live Open-Meteo conditions, hourly strip & 5-day forecast",
  },
  {
    id: "clock",
    name: "Clock",
    shortName: "Clock",
    icon: "Clock3",
    defaultShortcut: "Alt+9",
    defaultEnabled: true,
    description: "Notch-style digital/analog clock, date styles & world clocks",
  },
  {
    id: "units",
    name: "Units",
    shortName: "Units",
    icon: "ArrowLeftRight",
    defaultShortcut: "Alt+0",
    defaultEnabled: true,
    description: "Length, mass, temp, data, volume, speed, time & live currency",
  },
  {
    id: "links",
    name: "Links",
    shortName: "Links",
    icon: "Link2",
    defaultShortcut: "Alt+Shift+L",
    defaultEnabled: true,
    description: "Multi-engine web search bar & saved bookmarks from clipboard",
  },
  {
    id: "quick-actions",
    name: "Quick Actions",
    shortName: "Actions",
    icon: "Zap",
    defaultShortcut: "Alt+Shift+Q",
    defaultEnabled: true,
    description: "Pinned desktop apps, power actions & reusable text snippets",
  },
  {
    id: "screentime",
    name: "Screen Time",
    shortName: "Screen",
    icon: "Activity",
    defaultShortcut: "Alt+Shift+S",
    defaultEnabled: true,
    description: "App usage tracking, 7-day chart & daily limit alerts",
  },
  {
    id: "drop",
    name: "Drop",
    shortName: "Drop",
    icon: "Send",
    defaultShortcut: "Alt+Shift+D",
    defaultEnabled: true,
    description: "Send & receive files directly between PC and paired phone",
  },
  {
    id: "assistant",
    name: "AI Assistant",
    shortName: "AI Chat",
    icon: "Bot",
    defaultShortcut: "Alt+Shift+C",
    defaultEnabled: true,
    description: "Voice & text AI command center with Groq/Gemini failover and app control",
  },
  {
    id: "ai-usage",
    name: "AI Coding",
    shortName: "AI Usage",
    icon: "Sparkles",
    defaultShortcut: "Alt+Shift+A",
    defaultEnabled: true,
    description: "Read-only local token & cost dashboard for Codex CLI & Claude Code",
  },
];

export const DEFAULT_DOCK_ORDER: ModuleId[] = MODULE_MANIFESTS.map((m) => m.id);
