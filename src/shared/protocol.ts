import { z } from "zod";

export const ModuleIdSchema = z.enum([
  "home",
  "media",
  "system",
  "clipboard",
  "notes",
  "timers",
  "shelf",
  "drop",
  "weather",
  "clock",
  "units",
  "links",
  "quick-actions",
  "screentime",
  "ai-usage",
  "assistant",
]);

export type ModuleId = z.infer<typeof ModuleIdSchema>;

export const MediaControlsSupportSchema = z.object({
  play: z.boolean(),
  pause: z.boolean(),
  next: z.boolean(),
  prev: z.boolean(),
  seek: z.boolean(),
  shuffle: z.boolean(),
  repeat: z.boolean(),
});

export const MediaSessionSchema = z.object({
  sessionId: z.string().max(200),
  appId: z.string().max(200),
  appName: z.string().max(120),
  title: z.string().max(300),
  artist: z.string().max(300),
  album: z.string().max(300).optional().default(""),
  status: z.enum(["playing", "paused", "stopped", "changing", "opened", "closed"]),
  playing: z.boolean(),
  playbackType: z.enum(["music", "video", "image", "unknown"]).default("music"),
  positionSec: z.number().min(0).default(0),
  durationSec: z.number().min(0).default(0),
  startSec: z.number().min(0).default(0),
  endSec: z.number().min(0).default(0),
  isLive: z.boolean().default(false),
  lastUpdatedMs: z.number().default(0),
  artHash: z.string().max(64).default(""),
  artDataUrl: z.string().max(200_000).default(""),
  sourceIcon: z.string().max(64_000).optional().default(""),
  isAd: z.boolean().optional().default(false),
  viaExtension: z.boolean().optional().default(false),
  shuffleActive: z.boolean().nullable().optional().default(null),
  repeatMode: z.enum(["none", "track", "list"]).default("none"),
  controls: MediaControlsSupportSchema,
});

export type MediaSession = z.infer<typeof MediaSessionSchema>;

export const GlowConfigSchema = z.object({
  enabled: z.boolean().default(false),
  mode: z.enum(["aurora", "accent", "cyan", "pink", "sunset", "emerald", "purple", "custom"]).default("aurora"),
  customColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#00f0ff"),
  brightness: z.number().min(30).max(150).default(100),
  sleepBlackout: z.boolean().default(false),
  autoSleepIdleMinutes: z.number().min(0).max(240).default(0),
});

export type GlowConfig = z.infer<typeof GlowConfigSchema>;

export const PinnedAppSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(80),
  icon: z.string().max(40).default("settings"),
  target: z.string().min(1).max(500),
  iconDataUrl: z.string().max(150_000).optional(),
  bg: z.string().max(32).optional(),
});

export type PinnedApp = z.infer<typeof PinnedAppSchema>;

export const SystemStatusSchema = z.object({
  volume: z.number().min(-1).max(100),
  muted: z.boolean().default(false),
  brightness: z.number().min(-1).max(100),
  cpuPct: z.number().min(0).max(100).default(0),
  ramPct: z.number().min(0).max(100).default(0),
  ramUsedGb: z.number().min(0).default(0),
  ramTotalGb: z.number().min(0).default(0),
  diskPct: z.number().min(0).max(100).default(0),
  diskUsedGb: z.number().min(0).default(0),
  diskTotalGb: z.number().min(0).default(0),
  netDownBps: z.number().min(0).default(0),
  netUpBps: z.number().min(0).default(0),
  netLinkMbps: z.number().min(0).default(0),
  netType: z.string().max(40).default("Unknown"),
  netSsid: z.string().max(100).default(""),
  batteryPct: z.number().min(-1).max(100).default(-1),
  pluggedIn: z.boolean().default(true),
  hasBattery: z.boolean().default(false),
  batterySecondsRemaining: z.number().default(-1),
});

export type SystemStatus = z.infer<typeof SystemStatusSchema>;

export const AudioDeviceSchema = z.object({
  id: z.string().min(1).max(300),
  name: z.string().min(1).max(200),
  isDefault: z.boolean(),
});

export type AudioDevice = z.infer<typeof AudioDeviceSchema>;

export const RemoteCommandSchema = z.discriminatedUnion("cmd", [
  z.object({
    cmd: z.enum(["play", "pause", "playpause", "toggle", "next", "prev", "previous", "stop"]),
    sessionId: z.string().max(200).optional(),
    deviceId: z.string().min(4).max(80).optional(),
    token: z.string().max(128).optional(),
    ts: z.number().optional(),
    id: z.string().max(80).optional(),
  }),
  z.object({
    cmd: z.literal("seek"),
    value: z.number().min(0).max(86400),
    sessionId: z.string().max(200).optional(),
    deviceId: z.string().min(4).max(80).optional(),
    token: z.string().max(128).optional(),
    ts: z.number().optional(),
    id: z.string().max(80).optional(),
  }),
  z.object({
    cmd: z.literal("shuffle"),
    value: z.boolean(),
    sessionId: z.string().max(200).optional(),
    deviceId: z.string().min(4).max(80).optional(),
    token: z.string().max(128).optional(),
    ts: z.number().optional(),
    id: z.string().max(80).optional(),
  }),
  z.object({
    cmd: z.literal("repeat"),
    value: z.enum(["none", "track", "list"]),
    sessionId: z.string().max(200).optional(),
    deviceId: z.string().min(4).max(80).optional(),
    token: z.string().max(128).optional(),
    ts: z.number().optional(),
    id: z.string().max(80).optional(),
  }),
  z.object({
    cmd: z.literal("selectSource"),
    value: z.string().min(1).max(200),
    deviceId: z.string().min(4).max(80).optional(),
    token: z.string().max(128).optional(),
    ts: z.number().optional(),
    id: z.string().max(80).optional(),
  }),
  z.object({
    cmd: z.literal("setAccentColor"),
    value: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    deviceId: z.string().min(4).max(80).optional(),
    token: z.string().max(128).optional(),
    ts: z.number().optional(),
    id: z.string().max(80).optional(),
  }),
  z.object({
    cmd: z.literal("setSticker"),
    value: z.string().min(1).max(80),
    deviceId: z.string().min(4).max(80).optional(),
    token: z.string().max(128).optional(),
    ts: z.number().optional(),
    id: z.string().max(80).optional(),
  }),
  z.object({
    cmd: z.literal("setGlow"),
    value: GlowConfigSchema.partial(),
    deviceId: z.string().min(4).max(80).optional(),
    token: z.string().max(128).optional(),
    ts: z.number().optional(),
    id: z.string().max(80).optional(),
  }),
  z.object({
    cmd: z.enum([
      "toggleGlow",
      "toggleSleepBlackout",
      "lockPc",
      "sleepPc",
      "restartPc",
      "shutdownPc",
      "captureScreenshot",
      "toggleIsland",
      "refreshAiQuota",
    ]),
    value: z.unknown().optional(),
    deviceId: z.string().min(4).max(80).optional(),
    token: z.string().max(128).optional(),
    ts: z.number().optional(),
    id: z.string().max(80).optional(),
  }),
  z.object({
    cmd: z.literal("aiCommand"),
    value: z.object({
      prompt: z.string().max(8000).optional().default(""),
      audioBase64: z.string().max(2_500_000).optional(),
      audioMime: z.string().max(80).optional().default("audio/webm"),
    }),
    deviceId: z.string().min(4).max(80).optional(),
    token: z.string().max(128).optional(),
    ts: z.number().optional(),
    id: z.string().max(80).optional(),
  }),
  z.object({
    cmd: z.enum(["setVolume", "setBrightness", "setGlowBrightness"]),
    value: z.number().min(0).max(150),
    deviceId: z.string().min(4).max(80).optional(),
    token: z.string().max(128).optional(),
    ts: z.number().optional(),
    id: z.string().max(80).optional(),
  }),
  z.object({
    cmd: z.literal("setMute"),
    value: z.boolean(),
    deviceId: z.string().min(4).max(80).optional(),
    token: z.string().max(128).optional(),
    ts: z.number().optional(),
    id: z.string().max(80).optional(),
  }),
  z.object({
    cmd: z.literal("setAudioDevice"),
    value: z.string().min(1).max(300),
    deviceId: z.string().min(4).max(80).optional(),
    token: z.string().max(128).optional(),
    ts: z.number().optional(),
    id: z.string().max(80).optional(),
  }),
  z.object({
    cmd: z.literal("launchPinnedApp"),
    value: z.string().min(1).max(80), // Strictly pinned app ID only, never arbitrary path!
    deviceId: z.string().min(4).max(80).optional(),
    token: z.string().max(128).optional(),
    ts: z.number().optional(),
    id: z.string().max(80).optional(),
  }),
  z.object({
    cmd: z.literal("switchModule"),
    value: ModuleIdSchema,
    deviceId: z.string().min(4).max(80).optional(),
    token: z.string().max(128).optional(),
    ts: z.number().optional(),
    id: z.string().max(80).optional(),
  }),
  z.object({
    cmd: z.literal("clipboardPush"),
    value: z.string().min(1).max(32_000),
    deviceId: z.string().min(4).max(80).optional(),
    token: z.string().max(128).optional(),
    ts: z.number().optional(),
    id: z.string().max(80).optional(),
  }),
  z.object({
    cmd: z.literal("noteCreate"),
    value: z.object({
      title: z.string().max(120).optional().default(""),
      body: z.string().min(1).max(50_000),
    }),
    deviceId: z.string().min(4).max(80).optional(),
    token: z.string().max(128).optional(),
    ts: z.number().optional(),
    id: z.string().max(80).optional(),
  }),
  z.object({
    cmd: z.literal("timerAction"),
    value: z.object({
      kind: z.enum(["pomodoro", "countdown", "stopwatch", "water"]),
      action: z.enum(["start", "pause", "reset", "skip", "addGlass", "subGlass", "setMinutes"]),
      minutes: z.number().min(1).max(360).optional(),
    }),
    deviceId: z.string().min(4).max(80).optional(),
    token: z.string().max(128).optional(),
    ts: z.number().optional(),
    id: z.string().max(80).optional(),
  }),
]);

export type RemoteCommand = z.infer<typeof RemoteCommandSchema>;
