import crypto from "crypto";
import fs from "fs";
import path from "path";
import { z } from "zod";
import { DEFAULT_DOCK_ORDER } from "../shared/modules";
import {
  GlowConfigSchema,
  ModuleIdSchema,
  PinnedAppSchema,
  type GlowConfig,
  type ModuleId,
  type PinnedApp,
} from "../shared/protocol";

export const IdleStyleSchema = z.enum(["sticker", "eyes", "wave", "clock", "none"]);
export type IdleStyle = z.infer<typeof IdleStyleSchema>;

export const PairedDeviceSchema = z.object({
  deviceId: z.string().min(4).max(80),
  tokenHash: z.string().min(8).max(128),
  label: z.string().max(80).default("Phone"),
  pairedAt: z.number(),
  lastSeenAt: z.number().default(0),
  revoked: z.boolean().default(false),
});

export type PairedDevice = z.infer<typeof PairedDeviceSchema>;

export const FirebasePublicConfigSchema = z.object({
  apiKey: z.string().optional().default(""),
  authDomain: z.string().optional().default(""),
  databaseURL: z.string().optional().default(""),
  projectId: z.string().optional().default(""),
  storageBucket: z.string().optional().default(""),
  messagingSenderId: z.string().optional().default(""),
  appId: z.string().optional().default(""),
});

export type FirebasePublicConfig = z.infer<typeof FirebasePublicConfigSchema>;

export const ShortcutsConfigSchema = z.object({
  toggleIsland: z.string().default("CommandOrControl+Shift+Space"),
  modules: z.record(ModuleIdSchema, z.string()).default({
    home: "Alt+1",
    media: "Alt+2",
    system: "Alt+3",
    notes: "Alt+4",
    timers: "Alt+5",
    clipboard: "Alt+6",
    shelf: "Alt+7",
    weather: "Alt+8",
    clock: "Alt+9",
  }),
});

export const SettingsSchema = z.object({
  schemaVersion: z.literal(2).default(2),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#22d3ee"),
  roomCode: z.string().min(6).max(64).default(""),
  pairingSecret: z.string().min(16).max(128).default(""),
  pairedDevices: z.array(PairedDeviceSchema).default([]),
  currentSticker: z.string().max(80).default("cat_vibe"),
  showVinyl: z.boolean().default(true),
  idleStyle: IdleStyleSchema.default("eyes"),
  expandTrigger: z.enum(["hover", "click"]).default("hover"),
  collapseDelayMs: z.number().min(30).max(2000).default(85),
  hideOnFullscreen: z.boolean().default(true),
  launchAtStartup: z.boolean().default(false),
  reducedMotion: z.boolean().default(false),
  monitorId: z.number().nullable().default(null),
  customPosition: z
    .object({
      x: z.number(),
      y: z.number(),
    })
    .nullable()
    .default(null),
  timeFormat: z.enum(["12h", "24h"]).default("12h"),
  clockStyle: z.enum(["digital", "analog"]).default("digital"),
  clockShowSeconds: z.boolean().default(true),
  clockShowDate: z.boolean().default(true),
  clockDateStyle: z.enum(["full", "short", "compact"]).default("short"),
  worldClocks: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        timeZone: z.string(),
      })
    )
    .default([
      { id: "utc", label: "UTC", timeZone: "UTC" },
      { id: "london", label: "London", timeZone: "Europe/London" },
      { id: "tokyo", label: "Tokyo", timeZone: "Asia/Tokyo" },
    ]),
  weatherLocation: z
    .object({
      name: z.string(),
      latitude: z.number(),
      longitude: z.number(),
      country: z.string().optional().default(""),
    })
    .default({
      name: "New Delhi",
      latitude: 28.6139,
      longitude: 77.209,
      country: "India",
    }),
  weatherUnit: z.enum(["c", "f"]).default("c"),
  weatherAutoDetect: z.boolean().default(true),
  groqApiKey: z.string().max(300).default(""),
  geminiApiKey: z.string().max(300).default(""),
  aiPrimaryProvider: z.enum(["groq", "gemini"]).default("groq"),
  enabledModules: z.array(ModuleIdSchema).default(DEFAULT_DOCK_ORDER),
  dockOrder: z.array(ModuleIdSchema).default(DEFAULT_DOCK_ORDER),
  priorityMediaApps: z.array(z.string()).default(["spotify", "chrome", "msedge", "vlc"]),
  ignoredMediaApps: z.array(z.string()).default([]),
  enhancedExtensionMode: z.boolean().default(false),
  clipboardEnabled: z.boolean().default(true),
  clipboardRetentionDays: z.number().min(1).max(365).default(14),
  clipboardMaxItems: z.number().min(20).max(500).default(120),
  screenTimeDailyLimitMin: z.number().min(30).max(1440).default(480),
  screenTimePaused: z.boolean().default(false),
  screenTimeExcludedApps: z.array(z.string()).default([]),
  aiMonthlyBudgetUsd: z.number().min(1).max(5000).default(50),
  pinnedApps: z.array(PinnedAppSchema).default([
    { id: "calc", name: "Calculator", icon: "calculator", target: "calc.exe", bg: "#0284c7" },
    { id: "notepad", name: "Notepad", icon: "file-text", target: "notepad.exe", bg: "#0ea5e9" },
    { id: "terminal", name: "Terminal", icon: "terminal", target: "wt.exe", bg: "#18181b" },
    { id: "explorer", name: "Files", icon: "folder", target: "explorer.exe", bg: "#d97706" },
  ]),
  glow: GlowConfigSchema.default({
    enabled: false,
    mode: "aurora",
    customColor: "#00f0ff",
    brightness: 100,
    sleepBlackout: false,
    autoSleepIdleMinutes: 0,
  }),
  shortcuts: ShortcutsConfigSchema.default({
    toggleIsland: "CommandOrControl+Shift+Space",
    modules: {
      home: "Alt+1",
      media: "Alt+2",
      system: "Alt+3",
      notes: "Alt+4",
      timers: "Alt+5",
      clipboard: "Alt+6",
      shelf: "Alt+7",
      weather: "Alt+8",
      clock: "Alt+9",
    },
  }),
  firebaseConfig: FirebasePublicConfigSchema.default({}),
  onboardingCompleted: z.boolean().default(false),
});

export type AppSettings = z.infer<typeof SettingsSchema>;

export function generateRoomCode(): string {
  // 128-bit URL-safe room ID (32 hex chars) — strong against guessing
  return crypto.randomBytes(16).toString("hex");
}

export function generatePairingSecret(): string {
  return crypto.randomBytes(24).toString("base64url");
}

export function migrateLegacyV1Settings(
  raw: Record<string, unknown>,
  defaultFirebase: FirebasePublicConfig
): AppSettings {
  const glowRaw = (raw.glow && typeof raw.glow === "object" ? raw.glow : {}) as Record<string, unknown>;
  const glowParsed = GlowConfigSchema.safeParse(glowRaw);
  const pinnedRaw = Array.isArray(raw.pinnedApps) ? raw.pinnedApps : undefined;
  const pinnedApps: PinnedApp[] | undefined = pinnedRaw
    ? pinnedRaw
        .map((p) => PinnedAppSchema.safeParse(p))
        .filter((r): r is { success: true; data: PinnedApp } => r.success)
        .map((r) => r.data)
    : undefined;

  const customPos =
    raw.customPosition &&
    typeof raw.customPosition === "object" &&
    typeof (raw.customPosition as { x?: unknown }).x === "number" &&
    typeof (raw.customPosition as { y?: unknown }).y === "number"
      ? {
          x: (raw.customPosition as { x: number }).x,
          y: (raw.customPosition as { y: number }).y,
        }
      : null;

  const accentColor =
    typeof raw.accentColor === "string" && /^#[0-9a-fA-F]{6}$/.test(raw.accentColor)
      ? raw.accentColor
      : "#22d3ee";

  const existingRoom =
    typeof raw.roomCode === "string" && raw.roomCode.trim().length >= 6
      ? raw.roomCode.trim()
      : generateRoomCode();

  const fbRaw =
    raw.firebaseConfig && typeof raw.firebaseConfig === "object"
      ? (raw.firebaseConfig as Record<string, unknown>)
      : {};

  return SettingsSchema.parse({
    schemaVersion: 2,
    accentColor,
    roomCode: existingRoom,
    pairingSecret:
      typeof raw.pairingSecret === "string" && raw.pairingSecret.length >= 16
        ? raw.pairingSecret
        : generatePairingSecret(),
    pairedDevices: Array.isArray(raw.pairedDevices) ? raw.pairedDevices : [],
    currentSticker:
      typeof raw.currentSticker === "string" && raw.currentSticker.trim()
        ? raw.currentSticker.trim()
        : "cat_vibe",
    timeFormat: raw.timeFormat === "24h" ? "24h" : "12h",
    customPosition: customPos,
    glow: glowParsed.success ? glowParsed.data : undefined,
    pinnedApps: pinnedApps && pinnedApps.length > 0 ? pinnedApps : undefined,
    firebaseConfig: {
      ...defaultFirebase,
      ...fbRaw,
    },
  });
}

export class SettingsStore {
  private filePath: string;
  private backupPath: string;
  private settings: AppSettings;

  constructor(
    userDataDir: string,
    defaultFirebaseConfigInput: Partial<FirebasePublicConfig> = {}
  ) {
    this.defaultFirebaseConfig = FirebasePublicConfigSchema.parse(defaultFirebaseConfigInput);
    this.filePath = path.join(userDataDir, "settings.json");
    this.backupPath = path.join(userDataDir, "settings.v1.bak.json");
    this.settings = this.loadInternal();
  }
  private readonly defaultFirebaseConfig: FirebasePublicConfig;

  private loadInternal(): AppSettings {
    try {
      if (fs.existsSync(this.filePath)) {
        const text = fs.readFileSync(this.filePath, "utf8");
        const parsed = JSON.parse(text) as Record<string, unknown>;

        // Preserve v1 backup before upgrading in-place
        if (parsed.schemaVersion !== 2) {
          if (!fs.existsSync(this.backupPath)) {
            fs.writeFileSync(this.backupPath, text, "utf8");
          }
          const migrated = migrateLegacyV1Settings(parsed, this.defaultFirebaseConfig);
          this.saveRaw(migrated);
          return migrated;
        }

        const merged = {
          ...parsed,
          firebaseConfig: {
            ...this.defaultFirebaseConfig,
            ...(typeof parsed.firebaseConfig === "object" && parsed.firebaseConfig
              ? parsed.firebaseConfig
              : {}),
          },
        };

        const validated = SettingsSchema.safeParse(merged);
        if (validated.success) {
          const data = validated.data;
          if (!data.roomCode) data.roomCode = generateRoomCode();
          if (!data.pairingSecret) data.pairingSecret = generatePairingSecret();
          for (const modId of DEFAULT_DOCK_ORDER) {
            if (!data.dockOrder.includes(modId)) {
              data.dockOrder.push(modId);
              if (!data.enabledModules.includes(modId)) {
                data.enabledModules.push(modId);
              }
            }
          }
          return data;
        }
      }
    } catch {
      // fall through to clean defaults
    }

    const fresh = SettingsSchema.parse({
      schemaVersion: 2,
      roomCode: generateRoomCode(),
      pairingSecret: generatePairingSecret(),
      firebaseConfig: this.defaultFirebaseConfig,
    });
    this.saveRaw(fresh);
    return fresh;
  }

  get(): AppSettings {
    return this.settings;
  }

  update(patch: Partial<AppSettings>): AppSettings {
    const candidate = {
      ...this.settings,
      ...patch,
      glow: patch.glow ? { ...this.settings.glow, ...patch.glow } : this.settings.glow,
      shortcuts: patch.shortcuts
        ? {
            toggleIsland: patch.shortcuts.toggleIsland ?? this.settings.shortcuts.toggleIsland,
            modules: {
              ...this.settings.shortcuts.modules,
              ...(patch.shortcuts.modules ?? {}),
            },
          }
        : this.settings.shortcuts,
    };
    const parsed = SettingsSchema.parse(candidate);
    this.settings = parsed;
    this.saveRaw(parsed);
    return parsed;
  }

  rotateRoomCode(): AppSettings {
    return this.update({
      roomCode: generateRoomCode(),
      pairingSecret: generatePairingSecret(),
      pairedDevices: [],
    });
  }

  exportSanitized(): Record<string, unknown> {
    const {
      pairedDevices: _p,
      pairingSecret: _s,
      groqApiKey: _g,
      geminiApiKey: _gem,
      ...rest
    } = this.settings;
    return rest;
  }

  importFromJson(jsonText: string): AppSettings {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    const migrated = migrateLegacyV1Settings(
      {
        ...parsed,
        roomCode: this.settings.roomCode,
        pairingSecret: this.settings.pairingSecret,
        pairedDevices: this.settings.pairedDevices,
      },
      this.defaultFirebaseConfig
    );
    this.settings = migrated;
    this.saveRaw(migrated);
    return migrated;
  }

  private saveRaw(data: AppSettings): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(data, null, 2), "utf8");
    } catch {
      // ignore disk failure
    }
  }
}

export function normalizeGlowUpdate(
  current: GlowConfig,
  partial: Partial<GlowConfig>
): GlowConfig {
  return GlowConfigSchema.parse({ ...current, ...partial });
}
