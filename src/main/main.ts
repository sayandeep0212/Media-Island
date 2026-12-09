import {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  powerMonitor,
  safeStorage,
  screen,
  session,
  shell,
  Tray,
  type Display,
} from "electron";
import { autoUpdater } from "electron-updater";
import fs from "fs";
import os from "os";
import path from "path";
import QRCode from "qrcode";
import type { ModuleId, RemoteCommand } from "../shared/protocol";
import { FirebaseSyncService } from "./firebase-sync";
import { resolvePinnedAppIcons } from "./app-icons";
import { AppLogger } from "./logger";
import { MediaCoordinator } from "./media/coordinator";
import { AiAssistantService, type AiActionDirective } from "./modules/ai-assistant-service";
import { AiUsageService } from "./modules/ai-usage-service";
import { BluetoothService } from "./modules/bluetooth-service";
import { CaptureService, pickAreaOverlay } from "./modules/capture-service";
import { ClipboardStore } from "./modules/clipboard-store";
import { ConverterService, type PdfEditRequest } from "./modules/converter-service";
import { CurrencyService } from "./modules/currency-service";
import { DropStore } from "./modules/drop-store";
import { LinksStore } from "./modules/links-store";
import { NotesStore } from "./modules/notes-store";
import { ScreenTimeStore } from "./modules/screentime-store";
import { ShelfStore } from "./modules/shelf-store";
import { TimersStore } from "./modules/timers-store";
import { WeatherService } from "./modules/weather-service";
import { SecurityManager } from "./security";
import { LanServer } from "./server";
import { SettingsStore, type AppSettings, type FirebasePublicConfig } from "./settings";
import { SidecarSupervisor } from "./sidecar";

const GLOBAL_WEB_URL = "https://media-island.web.app";

const FALLBACK_FIREBASE_CONFIG: FirebasePublicConfig = {
  apiKey: "",
  authDomain: "media-island.firebaseapp.com",
  projectId: "media-island",
  databaseURL: "https://media-island-default-rtdb.firebaseio.com",
  storageBucket: "media-island.firebasestorage.app",
  messagingSenderId: "",
  appId: "",
};

function resolveAppBasePaths() {
  // Compiled main lives at app/dist/main/main.js
  const distDir = path.resolve(__dirname, ".."); // app/dist
  const appRoot = path.resolve(distDir, ".."); // app/
  const rendererDir = path.join(distDir, "renderer");
  const preloadPath = path.join(__dirname, "preload.js");
  const mobileDir = path.join(appRoot, "mobile");
  const stickersCatalogPath = path.join(appRoot, "stickers-catalog.json");

  const sidecarCandidates = [
    process.resourcesPath
      ? path.join(process.resourcesPath, "app.asar.unpacked", "bin", "media-island-core.exe")
      : "",
    process.resourcesPath ? path.join(process.resourcesPath, "bin", "media-island-core.exe") : "",
    path.join(appRoot, "bin", "media-island-core.exe").replace("app.asar", "app.asar.unpacked"),
  ].filter(Boolean);
  const sidecarPath =
    sidecarCandidates.find((p) => !p.includes("app.asar" + path.sep) && fs.existsSync(p)) ||
    sidecarCandidates[0];

  const iconCandidates = [
    path.join(appRoot, "icon.png"),
    path.join(appRoot, "assets", "icon.png"),
    process.resourcesPath ? path.join(process.resourcesPath, "icon.png") : "",
  ].filter(Boolean);
  const iconPath = iconCandidates.find((p) => fs.existsSync(p)) || iconCandidates[0];

  return { appRoot, rendererDir, preloadPath, mobileDir, stickersCatalogPath, sidecarPath, iconPath };
}

function loadEnvFirebaseConfig(appRoot: string): FirebasePublicConfig {
  const candidates = [
    path.join(appRoot, "..", ".env"),
    path.join(appRoot, ".env"),
    process.resourcesPath ? path.join(process.resourcesPath, ".env") : "",
    path.join(process.cwd(), ".env"),
  ].filter(Boolean);

  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) continue;
    try {
      const content = fs.readFileSync(envPath, "utf8");
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eq = trimmed.indexOf("=");
        if (eq > 0) {
          const k = trimmed.slice(0, eq).trim();
          const v = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
          if (!process.env[k]) process.env[k] = v;
        }
      }
    } catch {
      // ignore
    }
  }

  return {
    apiKey: process.env.FIREBASE_API_KEY || FALLBACK_FIREBASE_CONFIG.apiKey,
    authDomain:
      process.env.FIREBASE_AUTH_DOMAIN ||
      `${process.env.FIREBASE_PROJECT_ID || FALLBACK_FIREBASE_CONFIG.projectId}.firebaseapp.com`,
    projectId: process.env.FIREBASE_PROJECT_ID || FALLBACK_FIREBASE_CONFIG.projectId,
    databaseURL:
      process.env.FIREBASE_DATABASE_URL ||
      `https://${process.env.FIREBASE_PROJECT_ID || FALLBACK_FIREBASE_CONFIG.projectId}-default-rtdb.firebaseio.com`,
    storageBucket:
      process.env.FIREBASE_STORAGE_BUCKET ||
      `${process.env.FIREBASE_PROJECT_ID || FALLBACK_FIREBASE_CONFIG.projectId}.firebasestorage.app`,
    messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || "",
    appId: process.env.FIREBASE_APP_ID || "",
  };
}

const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
  process.exit(0);
}

app.setAppUserModelId("com.sayandeep0212.mediaisland");

let win: BrowserWindow | null = null;
let glowWin: BrowserWindow | null = null;
let settingsWin: BrowserWindow | null = null;
let tray: Tray | null = null;

let isIslandHiddenByUser = false;
let isFullscreenAutoHidden = false;
let currentMode: "collapsed" | "compact" | "expanded" | "hidden" = "collapsed";
let currentActiveModule: ModuleId = "home";
let latestSystemStatus: any = {
  volume: 50,
  muted: false,
  brightness: -1,
  cpuPct: 0,
  ramPct: 0,
  ramUsedGb: 0,
  ramTotalGb: 0,
  diskPct: 0,
  diskUsedGb: 0,
  diskTotalGb: 0,
  netDownBps: 0,
  netUpBps: 0,
  netLinkMbps: 0,
  netType: "Unknown",
  netSsid: "",
  batteryPct: -1,
  pluggedIn: true,
  hasBattery: false,
  batterySecondsRemaining: -1,
};
let latestAudioDevices: any[] = [];
let cachedStickersCatalog: unknown = null;

const paths = resolveAppBasePaths();
let logger: AppLogger;
let settingsStore: SettingsStore;
let security: SecurityManager;
let sidecar: SidecarSupervisor;
let mediaCoordinator: MediaCoordinator;
let timersStore: TimersStore;
let clipboardStore: ClipboardStore;
let notesStore: NotesStore;
let shelfStore: ShelfStore;
let weatherService: WeatherService;
let screenTimeStore: ScreenTimeStore;
let aiUsageService: AiUsageService;
let aiAssistant: AiAssistantService;
let bluetoothService: BluetoothService;
let converterService: ConverterService;
let captureService: CaptureService;
let dropStore: DropStore;
let linksStore: LinksStore;
let currencyService: CurrencyService;
let lanServer: LanServer;
let firebaseSync: FirebaseSyncService;

// Pure in-memory screenshot store (NEVER saved to laptop disk!)
let latestScreenshot: {
  id: string;
  capturedAt: number;
  width: number;
  height: number;
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  previewDataUrl: string;
} | null = null;

function getTargetDisplay(): Display {
  const displays = screen.getAllDisplays();
  const preferredId = settingsStore?.get().monitorId;
  if (preferredId !== null && preferredId !== undefined) {
    const found = displays.find((d) => d.id === preferredId);
    if (found) return found;
  }
  return screen.getPrimaryDisplay();
}

function getAnchoredNotchBounds(width: number, height: number): { x: number; y: number; width: number; height: number } {
  const display = getTargetDisplay();
  const area = display.workArea;
  const custom = settingsStore?.get().customPosition;
  let x = custom ? Math.round(custom.x) : Math.round(area.x + (area.width - width) / 2);
  let y = custom ? Math.round(custom.y) : Math.round(display.bounds.y);

  // If anchored at top center or left near top, keep top edge flush to notch
  if (!custom) {
    y = display.bounds.y;
  } else {
    // Keep window anchored centered around user's custom top-center X if width changes
    x = Math.max(area.x, Math.min(area.x + area.width - width, x));
    y = Math.max(display.bounds.y, Math.min(area.y + area.height - 60, y));
  }
  return { x, y, width, height };
}

function resizeNotchWindow(width: number, height: number): void {
  if (!win || win.isDestroyed()) return;
  const w = Math.max(180, Math.min(920, Math.round(width)));
  const h = Math.max(36, Math.min(640, Math.round(height)));
  const currentBounds = win.getBounds();
  const settings = settingsStore.get();
  const display = getTargetDisplay();

  let targetX: number;
  let targetY: number;

  if (settings.customPosition) {
    // Preserve center X when expanding/collapsing from custom position
    const currentCenterX = currentBounds.x + currentBounds.width / 2;
    targetX = Math.round(currentCenterX - w / 2);
    targetY = Math.round(settings.customPosition.y);
    targetX = Math.max(display.workArea.x, Math.min(display.workArea.x + display.workArea.width - w, targetX));
    targetY = Math.max(display.bounds.y, Math.min(display.workArea.y + display.workArea.height - 48, targetY));
  } else {
    const anchored = getAnchoredNotchBounds(w, h);
    targetX = anchored.x;
    targetY = anchored.y;
  }

  const cur = win.getBounds();
  if (cur.x === targetX && cur.y === targetY && cur.width === w && cur.height === h) {
    return;
  }
  // Unlock resizable briefly so Windows DWM never clamps or drops programmatic bounds changes
  win.setResizable(true);
  win.setBounds({ x: targetX, y: targetY, width: w, height: h }, false);
  win.setResizable(false);
}

function broadcastRenderer(channel: string, payload: unknown): void {
  for (const bw of [win, settingsWin, glowWin]) {
    if (bw && !bw.isDestroyed()) {
      bw.webContents.send(channel, payload);
    }
  }
}

function buildFullSyncState() {
  const settings = settingsStore.get();
  const mediaSnap = mediaCoordinator.getSnapshot();
  const notes = notesStore.list().slice(0, 8).map((n) => ({
    id: n.id,
    title: n.title || "Untitled",
    updatedAt: n.updatedAt,
    preview: n.body.slice(0, 100),
  }));
  const clip = clipboardStore.getState().items.slice(0, 8).map((c) => ({
    id: c.id,
    kind: c.kind,
    preview: c.preview,
    createdAt: c.createdAt,
  }));

  return {
    activeMedia: mediaSnap.active,
    sessions: mediaSnap.sessions.map((s) => ({
      sessionId: s.sessionId,
      appName: s.appName,
      title: s.title,
      artist: s.artist,
      playing: s.playing,
    })),
    system: latestSystemStatus,
    audioDevices: latestAudioDevices,
    accentColor: settings.accentColor,
    currentSticker: settings.currentSticker,
    idleStyle: settings.idleStyle,
    glow: settings.glow,
    activeModule: currentActiveModule,
    pinnedApps: settings.pinnedApps.map((p) => ({ id: p.id, name: p.name, icon: p.icon, bg: p.bg })),
    timersSummary: timersStore.getSnapshot(),
    recentNotes: notes,
    recentClipboard: clip,
    dropOffers: dropStore.list().filter((d) => d.direction === "pc-to-phone"),
    lanUrl: lanServer?.getLanUrl() || "",
    desktopVersion: app.getVersion(),
    screenshotMeta: latestScreenshot
      ? {
          id: latestScreenshot.id,
          capturedAt: latestScreenshot.capturedAt,
          width: latestScreenshot.width,
          height: latestScreenshot.height,
          previewDataUrl: latestScreenshot.previewDataUrl,
        }
      : null,
    aiChat: aiAssistant?.getHistory().slice(-14) ?? [],
    aiQuota: aiAssistant?.getQuotaSnapshot() ?? null,
  };
}

async function captureInMemoryScreenshot() {
  const display = getTargetDisplay();
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: { width: 1280, height: 720 },
  });
  const picked =
    sources.find((s) => s.display_id === String(display.id)) ?? sources[0];
  if (!picked || picked.thumbnail.isEmpty()) {
    return null;
  }
  const jpg = picked.thumbnail.toJPEG(78);
  const size = picked.thumbnail.getSize();
  const id = `shot_${Date.now()}`;
  latestScreenshot = {
    id,
    capturedAt: Date.now(),
    width: size.width,
    height: size.height,
    buffer: jpg,
    mimeType: "image/jpeg",
    fileName: `media-island-screen-${id}.jpg`,
    previewDataUrl: `data:image/jpeg;base64,${jpg.toString("base64")}`,
  };
  const meta = {
    id: latestScreenshot.id,
    capturedAt: latestScreenshot.capturedAt,
    width: latestScreenshot.width,
    height: latestScreenshot.height,
    previewDataUrl: latestScreenshot.previewDataUrl,
  };
  broadcastRenderer("screenshot:changed", meta);
  pushRemoteSync();
  return meta;
}

const SAFE_APP_TARGETS: Record<string, string> = {
  spotify: "spotify:",
  chrome: "chrome.exe",
  edge: "msedge.exe",
  msedge: "msedge.exe",
  vscode: "code",
  "vs code": "code",
  whatsapp: "whatsapp:",
  telegram: "tg:",
  terminal: "wt.exe",
  calculator: "calc.exe",
  calc: "calc.exe",
  files: "explorer.exe",
  explorer: "explorer.exe",
  notepad: "notepad.exe",
  settings: "ms-settings:",
};

async function executeAssistantAction(act: AiActionDirective): Promise<string> {
  switch (act.type) {
    case "open_app": {
      const q = String(act.target || "").trim().toLowerCase();
      if (!q) return "";
      const pinned = settingsStore
        .get()
        .pinnedApps.find((p) => p.id.toLowerCase() === q || p.name.toLowerCase() === q);
      if (pinned) {
        await sidecar.launchTarget(pinned.target);
        return `Opened ${pinned.name}`;
      }
      if (/^https?:\/\//i.test(q)) {
        await shell.openExternal(String(act.target));
        return `Opened URL`;
      }
      for (const [alias, target] of Object.entries(SAFE_APP_TARGETS)) {
        if (q.includes(alias)) {
          await sidecar.launchTarget(target);
          return `Opened ${alias}`;
        }
      }
      return "";
    }
    case "media_control": {
      const a = String(act.action || "playpause").toLowerCase();
      if (a === "play" || a === "pause" || a === "playpause" || a === "next" || a === "prev" || a === "stop") {
        await mediaCoordinator.dispatchControl(a);
        return `Media: ${a}`;
      }
      return "";
    }
    case "system_control": {
      const a = String(act.action || "").toLowerCase();
      if (a === "set_volume" && typeof act.value === "number") {
        const clamped = Math.max(0, Math.min(100, Math.round(act.value)));
        await sidecar.setVolume(clamped);
        applyLocalVolumeUpdate(clamped);
        return `Volume ${clamped}%`;
      }
      if (a === "mute") {
        await sidecar.setMute(true);
        applyLocalMuteUpdate(true);
        return "Muted audio";
      }
      if (a === "unmute") {
        await sidecar.setMute(false);
        applyLocalMuteUpdate(false);
        return "Unmuted audio";
      }
      if (a === "lock" || a === "sleep" || a === "restart" || a === "shutdown") {
        await sidecar.systemPower(a);
        return `Power: ${a}`;
      }
      if (a === "toggle_glow") {
        const g = settingsStore.get().glow;
        const u = settingsStore.update({ glow: { ...g, enabled: !g.enabled } });
        syncGlowWindow();
        broadcastRenderer("settings:changed", u);
        return `Edge Glow ${u.glow.enabled ? "ON" : "OFF"}`;
      }
      if (a === "blackout") {
        const g = settingsStore.get().glow;
        const u = settingsStore.update({ glow: { ...g, sleepBlackout: !g.sleepBlackout } });
        syncGlowWindow();
        broadcastRenderer("settings:changed", u);
        return `Blackout ${u.glow.sleepBlackout ? "ON" : "OFF"}`;
      }
      if (a === "switch_module" && typeof act.value === "string") {
        currentActiveModule = act.value as ModuleId;
        win?.webContents.send("shell:switch-module", act.value);
        return `Switched to ${act.value}`;
      }
      return "";
    }
    case "capture_screenshot": {
      const meta = await captureInMemoryScreenshot();
      return meta ? "Captured screen preview" : "Screenshot failed";
    }
    case "timer_action": {
      const a = String(act.action || "");
      if (a === "start_pomodoro") {
        timersStore.performAction({ kind: "pomodoro", action: "start" });
        return "Started Focus timer";
      }
      if (a === "pause_pomodoro") {
        timersStore.performAction({ kind: "pomodoro", action: "pause" });
        return "Paused Focus timer";
      }
      if (a === "set_countdown" && typeof act.value === "number") {
        timersStore.performAction({ kind: "countdown", action: "setMinutes", minutes: act.value });
        timersStore.performAction({ kind: "countdown", action: "start" });
        return `Started ${act.value}m timer`;
      }
      if (a === "add_water") {
        timersStore.performAction({ kind: "water", action: "addGlass" });
        return "+1 glass water";
      }
      return "";
    }
    case "create_note": {
      if (act.body) {
        notesStore.create(act.title || "AI Note", act.body);
        return "Saved note";
      }
      return "";
    }
    default:
      return "";
  }
}

function pushRemoteSync(immediate = false): void {
  const fullState = buildFullSyncState();
  lanServer?.broadcastState(fullState);
  firebaseSync?.pushState(fullState as any, immediate);
}

function applyLocalVolumeUpdate(level: number): void {
  const clamped = Math.max(0, Math.min(100, Math.round(level)));
  latestSystemStatus = { ...latestSystemStatus, volume: clamped };
  broadcastRenderer("system:status", latestSystemStatus);
  pushRemoteSync(false);
}

function applyLocalMuteUpdate(muted: boolean): void {
  latestSystemStatus = { ...latestSystemStatus, muted };
  broadcastRenderer("system:status", latestSystemStatus);
  pushRemoteSync(false);
}

function applyLocalBrightnessUpdate(level: number): void {
  const clamped = Math.max(0, Math.min(100, Math.round(level)));
  latestSystemStatus = { ...latestSystemStatus, brightness: clamped };
  broadcastRenderer("system:status", latestSystemStatus);
  pushRemoteSync(false);
}

async function handleRemoteCommand(cmd: RemoteCommand): Promise<void> {
  logger.info("remote", `Command: ${cmd.cmd}`);
  switch (cmd.cmd) {
    case "play":
    case "pause":
    case "playpause":
    case "toggle":
    case "next":
    case "prev":
    case "previous":
    case "stop":
      await mediaCoordinator.dispatchControl(cmd.cmd, cmd.sessionId);
      break;
    case "seek":
      await mediaCoordinator.dispatchControl("seek", cmd.sessionId, cmd.value);
      break;
    case "shuffle":
      await mediaCoordinator.dispatchControl("shuffle", cmd.sessionId, cmd.value);
      break;
    case "repeat":
      await mediaCoordinator.dispatchControl("repeat", cmd.sessionId, cmd.value);
      break;
    case "selectSource":
      mediaCoordinator.selectSource(cmd.value);
      break;
    case "setAccentColor": {
      const updated = settingsStore.update({ accentColor: cmd.value });
      broadcastRenderer("settings:changed", updated);
      break;
    }
    case "setSticker": {
      const updated = settingsStore.update({ currentSticker: cmd.value });
      broadcastRenderer("settings:changed", updated);
      break;
    }
    case "setIdleStyle": {
      const updated = settingsStore.update({ idleStyle: cmd.value });
      broadcastRenderer("settings:changed", updated);
      break;
    }
    case "setGlow": {
      const curr = settingsStore.get().glow;
      const updated = settingsStore.update({ glow: { ...curr, ...cmd.value } });
      syncGlowWindow();
      broadcastRenderer("settings:changed", updated);
      break;
    }
    case "toggleGlow": {
      const curr = settingsStore.get().glow;
      const updated = settingsStore.update({ glow: { ...curr, enabled: !curr.enabled } });
      syncGlowWindow();
      broadcastRenderer("settings:changed", updated);
      break;
    }
    case "toggleSleepBlackout": {
      const curr = settingsStore.get().glow;
      const updated = settingsStore.update({ glow: { ...curr, sleepBlackout: !curr.sleepBlackout } });
      syncGlowWindow();
      broadcastRenderer("settings:changed", updated);
      break;
    }
    case "setGlowBrightness": {
      const curr = settingsStore.get().glow;
      const clamped = Math.max(10, Math.min(150, Math.round(cmd.value)));
      const updated = settingsStore.update({ glow: { ...curr, brightness: clamped } });
      syncGlowWindow();
      broadcastRenderer("settings:changed", updated);
      break;
    }
    case "setVolume": {
      const vol = Math.max(0, Math.min(100, Math.round(cmd.value)));
      await sidecar.setVolume(vol);
      applyLocalVolumeUpdate(vol);
      return;
    }
    case "setMute":
      await sidecar.setMute(cmd.value);
      applyLocalMuteUpdate(cmd.value);
      return;
    case "setBrightness": {
      const b = Math.max(0, Math.min(100, Math.round(cmd.value)));
      await sidecar.setBrightness(b);
      applyLocalBrightnessUpdate(b);
      return;
    }
    case "setAudioDevice":
      await sidecar.setAudioDevice(cmd.value);
      refreshAudioDevices();
      break;
    case "lockPc":
      await sidecar.systemPower("lock");
      break;
    case "sleepPc":
      await sidecar.systemPower("sleep");
      break;
    case "restartPc":
      await sidecar.systemPower("restart");
      break;
    case "shutdownPc":
      await sidecar.systemPower("shutdown");
      break;
    case "captureScreenshot":
      await captureInMemoryScreenshot();
      break;
    case "aiCommand":
      await aiAssistant.handleInput({
        prompt: cmd.value.prompt,
        audioBase64: cmd.value.audioBase64,
        audioMime: cmd.value.audioMime,
        source: "mobile",
      });
      break;
    case "toggleIsland":
      toggleIslandVisibility();
      break;
    case "refreshAiQuota":
      await aiAssistant.refreshQuotaStatus();
      break;
    case "switchModule":
      currentActiveModule = cmd.value;
      if (isIslandHiddenByUser) showNotchWindow();
      win?.webContents.send("shell:switch-module", cmd.value);
      break;
    case "launchPinnedApp": {
      const match = settingsStore.get().pinnedApps.find((p) => p.id === cmd.value);
      if (match) {
        await sidecar.launchTarget(match.target);
      }
      break;
    }
    case "clipboardPush":
      await sidecar.setClipboardText(cmd.value);
      clipboardStore.ingestEvent({ kind: "text", text: cmd.value });
      break;
    case "noteCreate":
      notesStore.create(cmd.value.title, cmd.value.body);
      break;
    case "timerAction":
      timersStore.performAction(cmd.value);
      break;
  }
  pushRemoteSync(true);
}

function createNotchWindow(): void {
  const initial = getAnchoredNotchBounds(248, 42);
  win = new BrowserWindow({
    width: initial.width,
    height: initial.height,
    x: initial.x,
    y: initial.y,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    minimizable: false,
    maximizable: false,
    title: "Media Island",
    icon: paths.iconPath,
    webPreferences: {
      preload: paths.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.setAlwaysOnTop(true, "screen-saver", 1);
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(path.join(paths.rendererDir, "index.html"));

  win.on("closed", () => {
    win = null;
  });
}

function ensureGlowWindow(): void {
  if (glowWin && !glowWin.isDestroyed()) return;
  const display = getTargetDisplay();
  glowWin = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    resizable: false,
    show: false,
    webPreferences: {
      preload: paths.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  glowWin.setIgnoreMouseEvents(true);
  glowWin.setAlwaysOnTop(true, "screen-saver", 0);
  glowWin.loadFile(path.join(paths.rendererDir, "glow.html"));
  glowWin.on("closed", () => {
    glowWin = null;
  });
}

function syncGlowWindow(): void {
  const g = settingsStore.get().glow;
  const active = g.enabled || g.sleepBlackout;
  mediaCoordinator?.recomputeAndEmit();
  if (!active) {
    if (glowWin && !glowWin.isDestroyed()) glowWin.hide();
    return;
  }
  ensureGlowWindow();
  if (glowWin && !glowWin.isDestroyed()) {
    const d = getTargetDisplay();
    glowWin.setBounds(d.bounds);
    glowWin.showInactive();
    glowWin.webContents.send("glow:changed", g);
  }
}

function openSettingsWindow(tab?: string): void {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.focus();
    if (tab) settingsWin.webContents.send("shell:switch-module", tab);
    return;
  }

  settingsWin = new BrowserWindow({
    width: 920,
    height: 700,
    minWidth: 760,
    minHeight: 560,
    title: "Media Island Settings",
    icon: paths.iconPath,
    backgroundColor: "#090b10",
    autoHideMenuBar: true,
    webPreferences: {
      preload: paths.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const query = tab ? `?tab=${encodeURIComponent(tab)}` : "";
  settingsWin.loadFile(path.join(paths.rendererDir, "settings.html"), { search: query });
  settingsWin.on("closed", () => {
    settingsWin = null;
  });
}

function showNotchWindow(): void {
  isIslandHiddenByUser = false;
  if (!win || win.isDestroyed()) {
    createNotchWindow();
  } else {
    win.showInactive();
  }
  mediaCoordinator.setIslandSurfaceState(true, currentMode === "expanded");
  rebuildTrayMenu();
}

function hideNotchWindow(): void {
  isIslandHiddenByUser = true;
  if (win && !win.isDestroyed()) {
    win.hide();
  }
  mediaCoordinator.setIslandSurfaceState(false, false);
  rebuildTrayMenu();
}

function toggleIslandVisibility(): void {
  if (isIslandHiddenByUser || !win || !win.isVisible()) {
    showNotchWindow();
  } else {
    hideNotchWindow();
  }
}

function registerShortcuts(): void {
  globalShortcut.unregisterAll();
  const s = settingsStore.get();

  try {
    if (s.shortcuts.toggleIsland) {
      globalShortcut.register(s.shortcuts.toggleIsland, () => {
        if (isIslandHiddenByUser) showNotchWindow();
        win?.webContents.send("shell:toggle-expand");
      });
    }
  } catch {
    // ignore invalid accelerator
  }

  for (const modId of s.enabledModules) {
    const accel = s.shortcuts.modules[modId];
    if (!accel) continue;
    try {
      globalShortcut.register(accel, () => {
        currentActiveModule = modId;
        if (isIslandHiddenByUser) showNotchWindow();
        win?.show();
        win?.webContents.send("shell:switch-module", modId);
      });
    } catch {
      // ignore conflicting accelerator
    }
  }
}

function createTray(): void {
  const img = fs.existsSync(paths.iconPath)
    ? nativeImage.createFromPath(paths.iconPath).resize({ width: 16, height: 16 })
    : nativeImage.createEmpty();
  tray = new Tray(img);
  tray.setToolTip("Media Island");
  tray.on("click", () => toggleIslandVisibility());
  rebuildTrayMenu();
}

function rebuildTrayMenu(): void {
  if (!tray) return;
  const g = settingsStore.get().glow;
  const menu = Menu.buildFromTemplate([
    {
      label: isIslandHiddenByUser ? "Show Media Island" : "Hide Media Island",
      click: () => toggleIslandVisibility(),
    },
    {
      label: "Snap to Top-Center",
      click: () => {
        settingsStore.update({ customPosition: null });
        resizeNotchWindow(currentMode === "expanded" ? 696 : 248, currentMode === "expanded" ? 432 : 42);
      },
    },
    { type: "separator" },
    {
      label: g.enabled ? "Disable Edge Glow" : "Enable Edge Glow",
      click: () => {
        const updated = settingsStore.update({ glow: { ...g, enabled: !g.enabled } });
        syncGlowWindow();
        broadcastRenderer("settings:changed", updated);
        rebuildTrayMenu();
      },
    },
    {
      label: "Settings & Pairing...",
      click: () => openSettingsWindow(),
    },
    { type: "separator" },
    {
      label: "Quit Media Island",
      click: () => app.quit(),
    },
  ]);
  tray.setContextMenu(menu);
}

async function refreshSystemStatus(): Promise<void> {
  try {
    latestSystemStatus = await sidecar.getSystemStatus();
    broadcastRenderer("system:status", latestSystemStatus);
    pushRemoteSync();
  } catch {
    // sidecar may be restarting
  }
}

async function refreshAudioDevices(): Promise<void> {
  try {
    latestAudioDevices = await sidecar.listAudioDevices();
  } catch {
    // ignore
  }
}

let dragSaveTimer: NodeJS.Timeout | null = null;
let shrinkBoundsTimer: NodeJS.Timeout | null = null;
let hoverExitWatcher: NodeJS.Timeout | null = null;
let hoverOutsideTicks = 0;

function stopHoverExitWatcher(): void {
  if (hoverExitWatcher) {
    clearInterval(hoverExitWatcher);
    hoverExitWatcher = null;
  }
  hoverOutsideTicks = 0;
}

function startHoverExitWatcher(): void {
  if (hoverExitWatcher) return;
  hoverOutsideTicks = 0;
  hoverExitWatcher = setInterval(() => {
    if (!win || win.isDestroyed() || currentMode !== "expanded") {
      stopHoverExitWatcher();
      return;
    }
    if ((settingsStore?.get().expandTrigger || "hover") !== "hover") {
      stopHoverExitWatcher();
      return;
    }
    const pt = screen.getCursorScreenPoint();
    const b = win.getBounds();
    const inside =
      pt.x >= b.x - 4 &&
      pt.x <= b.x + b.width + 4 &&
      pt.y >= b.y - 4 &&
      pt.y <= b.y + b.height + 4;
    if (inside) {
      hoverOutsideTicks = 0;
    } else {
      hoverOutsideTicks += 1;
      const neededTicks = Math.max(1, Math.round((settingsStore?.get().collapseDelayMs ?? 85) / 60));
      if (hoverOutsideTicks >= neededTicks) {
        stopHoverExitWatcher();
        win.webContents.send("shell:force-collapse");
      }
    }
  }, 60);
}

function registerIpcHandlers(): void {
  ipcMain.on("shell:surface-state", (_ev, payload: { mode: typeof currentMode; width: number; height: number; activeModule?: ModuleId }) => {
    const prevMode = currentMode;
    currentMode = payload.mode;
    if (payload.activeModule) currentActiveModule = payload.activeModule;
    if (payload.mode === "hidden") {
      stopHoverExitWatcher();
      if (shrinkBoundsTimer) {
        clearTimeout(shrinkBoundsTimer);
        shrinkBoundsTimer = null;
      }
      hideNotchWindow();
      return;
    }
    if (!isFullscreenAutoHidden && !isIslandHiddenByUser) {
      if (shrinkBoundsTimer) {
        clearTimeout(shrinkBoundsTimer);
        shrinkBoundsTimer = null;
      }
      if (prevMode === "expanded" && payload.mode !== "expanded") {
        stopHoverExitWatcher();
        // Let the renderer's spring settle cleanly before snapping HWND bounds shut
        shrinkBoundsTimer = setTimeout(() => {
          shrinkBoundsTimer = null;
          if (!isFullscreenAutoHidden && !isIslandHiddenByUser && currentMode !== "expanded") {
            resizeNotchWindow(payload.width, payload.height);
          }
        }, 165);
      } else {
        resizeNotchWindow(payload.width, payload.height);
      }
      if (payload.mode === "expanded") {
        startHoverExitWatcher();
      } else {
        stopHoverExitWatcher();
      }
    }
    mediaCoordinator.setIslandSurfaceState(
      !isIslandHiddenByUser && !isFullscreenAutoHidden,
      payload.mode === "expanded"
    );
  });

  ipcMain.on("shell:move-delta", (_ev, delta: { dx: number; dy: number }) => {
    if (!win || win.isDestroyed()) return;
    const b = win.getBounds();
    const display = screen.getDisplayNearestPoint({ x: b.x + b.width / 2, y: b.y });
    const nextX = Math.max(
      display.workArea.x,
      Math.min(display.workArea.x + display.workArea.width - b.width, Math.round(b.x + delta.dx))
    );
    const nextY = Math.max(
      display.bounds.y,
      Math.min(display.workArea.y + display.workArea.height - 48, Math.round(b.y + delta.dy))
    );
    win.setPosition(nextX, nextY, false);
    if (dragSaveTimer) clearTimeout(dragSaveTimer);
    const monitorId = display.id;
    dragSaveTimer = setTimeout(() => {
      dragSaveTimer = null;
      settingsStore.update({ customPosition: { x: nextX, y: nextY }, monitorId });
    }, 220);
  });

  ipcMain.handle("shell:snap-top-center", () => {
    settingsStore.update({ customPosition: null });
    resizeNotchWindow(currentMode === "expanded" ? 696 : 248, currentMode === "expanded" ? 432 : 42);
    return settingsStore.get();
  });

  ipcMain.handle("shell:hide", () => hideNotchWindow());
  ipcMain.handle("shell:show", () => showNotchWindow());
  ipcMain.handle("shell:open-settings", (_ev, tab?: string) => openSettingsWindow(tab));
  ipcMain.handle("shell:open-external", (_ev, rawUrl: string) => {
    if (/^https?:\/\//i.test(rawUrl)) return shell.openExternal(rawUrl);
    return false;
  });

  ipcMain.on("shell:notify", (_ev, payload: { title: string; body: string }) => {
    if (Notification.isSupported()) {
      new Notification({ title: payload.title, body: payload.body }).show();
    }
  });

  ipcMain.handle("shell:app-info", () => ({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    sidecar: sidecar.getHealth(),
    lanUrl: lanServer.getLanUrl(),
  }));

  ipcMain.handle("shell:displays", () =>
    screen.getAllDisplays().map((d, i) => ({
      id: d.id,
      label: d.label || `Display ${i + 1}`,
      bounds: d.bounds,
      scaleFactor: d.scaleFactor,
      primary: d.id === screen.getPrimaryDisplay().id,
    }))
  );

  ipcMain.handle("shell:pick-files", async (_ev, multi: boolean) => {
    const res = await dialog.showOpenDialog({
      properties: multi ? ["openFile", "multiSelections"] : ["openFile"],
    });
    return res.canceled ? [] : res.filePaths;
  });

  ipcMain.on("shelf:start-drag", (ev, filePath: string) => {
    if (!filePath || !fs.existsSync(filePath)) return;
    const icon = nativeImage.createFromPath(paths.iconPath).resize({ width: 32, height: 32 });
    ev.sender.startDrag({ file: filePath, icon });
  });

  // Settings & Pairing
  ipcMain.handle("settings:get", () => settingsStore.get());
  ipcMain.handle("settings:update", (_ev, patch: Partial<AppSettings>) => {
    const prev = settingsStore.get();
    const updated = settingsStore.update(patch);
    if (patch.launchAtStartup !== undefined && patch.launchAtStartup !== prev.launchAtStartup) {
      app.setLoginItemSettings({ openAtLogin: updated.launchAtStartup });
    }
    if (patch.shortcuts || patch.enabledModules) registerShortcuts();
    if (patch.glow) syncGlowWindow();
    if (patch.monitorId !== undefined || patch.customPosition !== undefined) {
      resizeNotchWindow(currentMode === "expanded" ? 696 : 248, currentMode === "expanded" ? 432 : 42);
    }
    if (patch.clipboardEnabled !== undefined) {
      sidecar.setClipboardWatch(updated.clipboardEnabled);
    }
    mediaCoordinator.recomputeAndEmit();
    broadcastRenderer("settings:changed", updated);
    rebuildTrayMenu();
    pushRemoteSync();
    return updated;
  });

  ipcMain.handle("settings:rotate-room", async () => {
    security.releaseActive();
    const updated = settingsStore.rotateRoomCode();
    await firebaseSync.connect(updated.firebaseConfig, updated.roomCode);
    broadcastRenderer("settings:changed", updated);
    pushRemoteSync();
    return updated;
  });

  ipcMain.handle("settings:revoke-device", (_ev, deviceId: string) => {
    security.revokeDevice(deviceId);
    const updated = settingsStore.get();
    broadcastRenderer("settings:changed", updated);
    return updated;
  });

  ipcMain.handle("settings:pairing-info", async () => {
    const s = settingsStore.get();
    const lanUrl = lanServer.getLanUrl();
    const qrPayloadUrl = `${GLOBAL_WEB_URL}/?room=${encodeURIComponent(
      s.roomCode
    )}&lan=${encodeURIComponent(lanUrl)}#k=${encodeURIComponent(s.pairingSecret)}`;
    const qrDataUrl = await QRCode.toDataURL(qrPayloadUrl, {
      margin: 1,
      width: 220,
      color: { dark: "#ffffff", light: "#0a0e17" },
    });
    return {
      roomCode: s.roomCode,
      pairingKey: s.pairingSecret,
      lanUrl,
      webUrl: GLOBAL_WEB_URL,
      qrPayloadUrl,
      qrDataUrl,
      activeClient: security.getActiveInfo(),
      pairedDevices: s.pairedDevices,
    };
  });

  ipcMain.handle("settings:export", async () => {
    const res = await dialog.showSaveDialog({
      title: "Export Media Island Settings",
      defaultPath: "media-island-settings.json",
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (res.canceled || !res.filePath) return { saved: false };
    fs.writeFileSync(res.filePath, JSON.stringify(settingsStore.exportSanitized(), null, 2), "utf8");
    return { saved: true, path: res.filePath };
  });

  ipcMain.handle("settings:import", async () => {
    const res = await dialog.showOpenDialog({
      title: "Import Media Island Settings",
      filters: [{ name: "JSON", extensions: ["json"] }],
      properties: ["openFile"],
    });
    if (res.canceled || !res.filePaths[0]) return { imported: false };
    const text = fs.readFileSync(res.filePaths[0], "utf8");
    const updated = settingsStore.importFromJson(text);
    broadcastRenderer("settings:changed", updated);
    registerShortcuts();
    syncGlowWindow();
    return { imported: true, settings: updated };
  });

  ipcMain.handle("settings:export-diagnostics", async () => {
    const res = await dialog.showSaveDialog({
      title: "Export Diagnostics Bundle",
      defaultPath: `media-island-diagnostics-${Date.now()}.json`,
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (res.canceled || !res.filePath) return { saved: false };
    const payload = {
      version: app.getVersion(),
      os: `${os.platform()} ${os.release()} (${os.arch()})`,
      sidecar: sidecar.getHealth(),
      sourceHealth: mediaCoordinator.runSourceHealthCheck(),
      sanitizedSettings: settingsStore.exportSanitized(),
      recentLogs: logger.getRecentLines(200),
    };
    fs.writeFileSync(res.filePath, JSON.stringify(payload, null, 2), "utf8");
    return { saved: true, path: res.filePath };
  });

  // Media
  ipcMain.handle("media:health-check", () => mediaCoordinator.runSourceHealthCheck());
  ipcMain.handle("media:snapshot", () => mediaCoordinator.getSnapshot());
  ipcMain.handle("media:control", (_ev, p: { cmd: any; sessionId?: string; value?: any }) =>
    mediaCoordinator.dispatchControl(p.cmd, p.sessionId, p.value)
  );
  ipcMain.handle("media:select-source", (_ev, sessionId: string | null) =>
    mediaCoordinator.selectSource(sessionId)
  );

  // System
  ipcMain.handle("system:status", () => latestSystemStatus);
  ipcMain.handle("system:set-volume", async (_ev, level: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(level)));
    const ok = await sidecar.setVolume(clamped);
    applyLocalVolumeUpdate(clamped);
    return ok;
  });
  ipcMain.handle("system:set-mute", async (_ev, muted: boolean) => {
    const ok = await sidecar.setMute(muted);
    applyLocalMuteUpdate(muted);
    return ok;
  });
  ipcMain.handle("system:set-brightness", async (_ev, level: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(level)));
    const ok = await sidecar.setBrightness(clamped);
    applyLocalBrightnessUpdate(clamped);
    return ok;
  });
  ipcMain.handle("system:audio-devices", () => sidecar.listAudioDevices());
  ipcMain.handle("system:set-audio-device", async (_ev, deviceId: string) => {
    const ok = await sidecar.setAudioDevice(deviceId);
    await refreshAudioDevices();
    return ok;
  });
  ipcMain.handle("system:power", (_ev, action: "lock" | "sleep" | "shutdown" | "restart") =>
    sidecar.systemPower(action)
  );
  ipcMain.handle("system:capture-screenshot", () => captureInMemoryScreenshot());
  ipcMain.handle("system:launch-pinned", (_ev, appId: string) => {
    const match = settingsStore.get().pinnedApps.find((p) => p.id === appId);
    if (!match) return false;
    return sidecar.launchTarget(match.target);
  });
  ipcMain.handle("system:resolve-app-icons", () =>
    resolvePinnedAppIcons(settingsStore.get().pinnedApps)
  );

  // Glow
  ipcMain.handle("glow:update", (_ev, patch: Record<string, unknown>) => {
    const curr = settingsStore.get().glow;
    const updated = settingsStore.update({ glow: { ...curr, ...patch } });
    syncGlowWindow();
    broadcastRenderer("settings:changed", updated);
    pushRemoteSync();
    return updated.glow;
  });

  // Lazy Stickers Catalog
  ipcMain.handle("stickers:catalog", () => {
    if (cachedStickersCatalog) return cachedStickersCatalog;
    const candidates = [
      paths.stickersCatalogPath,
      path.join(paths.appRoot, "mobile", "stickers-catalog.json"),
      path.join(paths.appRoot, "..", "scripts", "stickers-catalog.json"),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) {
        try {
          const raw = JSON.parse(fs.readFileSync(p, "utf8"));
          const stickers = Array.isArray(raw)
            ? raw
            : Array.isArray(raw?.stickers)
            ? raw.stickers
            : [];
          const categories = !Array.isArray(raw) && raw?.categories ? raw.categories : {};
          if (stickers.length > 0) {
            cachedStickersCatalog = { categories, stickers };
            return cachedStickersCatalog;
          }
        } catch {
          // try next candidate
        }
      }
    }
    return { categories: {}, stickers: [] };
  });

  // Modules IPC
  ipcMain.handle("timers:get", () => timersStore.getSnapshot());
  ipcMain.handle("timers:action", (_ev, payload: any) => timersStore.performAction(payload));

  ipcMain.handle("clipboard:get", () => clipboardStore.getState());
  ipcMain.handle("clipboard:paused", (_ev, paused: boolean) => clipboardStore.setPaused(paused));
  ipcMain.handle("clipboard:pin", (_ev, id: string) => clipboardStore.togglePin(id));
  ipcMain.handle("clipboard:delete", (_ev, id: string) => clipboardStore.deleteItem(id));
  ipcMain.handle("clipboard:clear", (_ev, all: boolean) =>
    all ? clipboardStore.clearAll() : clipboardStore.clearUnpinned()
  );
  ipcMain.handle("clipboard:copy-item", async (_ev, id: string) => {
    const item = clipboardStore.getItem(id);
    if (!item) return false;
    if (item.text) return sidecar.setClipboardText(item.text);
    if (item.files?.length) return sidecar.setClipboardText(item.files.join("\n"));
    return false;
  });

  ipcMain.handle("notes:list", () => notesStore.list());
  ipcMain.handle("notes:create", (_ev, p: { title: string; body: string }) =>
    notesStore.create(p.title, p.body)
  );
  ipcMain.handle("notes:update", (_ev, p: { id: string; patch: any }) =>
    notesStore.update(p.id, p.patch)
  );
  ipcMain.handle("notes:delete", (_ev, id: string) => notesStore.remove(id));

  ipcMain.handle("weather:get", (_ev, force: boolean) => weatherService.getWeather(force));
  ipcMain.handle("weather:search", (_ev, q: string) => weatherService.searchCities(q));
  ipcMain.handle("weather:detect-location", () => weatherService.detectDeviceLocation());

  ipcMain.handle("currency:get", (_ev, force: boolean) => currencyService.getRates(force));

  ipcMain.handle("links:get", () => linksStore.get());
  ipcMain.handle("links:set-engine", (_ev, id: string) => linksStore.setActiveEngine(id));
  ipcMain.handle("links:add-engine", (_ev, p: { name: string; urlTemplate: string }) =>
    linksStore.addCustomEngine(p.name, p.urlTemplate)
  );
  ipcMain.handle("links:add-saved", (_ev, p: { url: string; title?: string }) =>
    linksStore.addSavedLink(p.url, p.title)
  );
  ipcMain.handle("links:remove-saved", (_ev, id: string) => linksStore.removeSavedLink(id));

  ipcMain.handle("shelf:list", () => shelfStore.list());
  ipcMain.handle("shelf:create", (_ev, p: { name: string; mode: "reference" | "copy" }) =>
    shelfStore.createShelf(p.name, p.mode)
  );
  ipcMain.handle("shelf:set-mode", (_ev, p: { id: string; mode: "reference" | "copy" }) =>
    shelfStore.setShelfMode(p.id, p.mode)
  );
  ipcMain.handle("shelf:add-files", (_ev, p: { id: string; paths: string[] }) =>
    shelfStore.addFiles(p.id, p.paths)
  );
  ipcMain.handle("shelf:remove-item", (_ev, p: { id: string; itemId: string }) =>
    shelfStore.removeItem(p.id, p.itemId)
  );
  ipcMain.handle("shelf:clear", (_ev, id: string) => shelfStore.clearShelf(id));
  ipcMain.handle("shelf:delete", (_ev, id: string) => shelfStore.deleteShelf(id));

  ipcMain.handle("screentime:get", () => screenTimeStore.getSummary());
  ipcMain.handle("screentime:reset-today", () => screenTimeStore.resetToday());

  ipcMain.handle("drop:list", () => dropStore.list());
  ipcMain.handle("drop:offer-pc", (_ev, filePaths: string[]) => dropStore.offerFromPc(filePaths));
  ipcMain.handle("drop:remove", (_ev, id: string) => dropStore.remove(id));
  ipcMain.handle("drop:open-folder", () => shell.openPath(dropStore.getReceiveDir()));

  ipcMain.handle("ai-usage:get", (_ev, force: boolean) => aiUsageService.getSummary(force));

  ipcMain.handle("assistant:history", () => aiAssistant.getHistory());
  ipcMain.handle("assistant:send", (_ev, payload: { prompt?: string; audioBase64?: string; audioMime?: string }) =>
    aiAssistant.handleInput({ ...payload, source: "desktop" })
  );
  ipcMain.handle("assistant:clear", () => aiAssistant.clearHistory());
  ipcMain.handle("assistant:quota", () => aiAssistant.getQuotaSnapshot());
  ipcMain.handle("assistant:refresh-quota", () => aiAssistant.refreshQuotaStatus());

  ipcMain.handle("shell:set-content-protection", (_ev, enabled: boolean) => {
    if (win && !win.isDestroyed()) {
      win.setContentProtection(Boolean(enabled));
    }
    return Boolean(enabled);
  });
  ipcMain.handle("shell:open-path", (_ev, targetPath: string) => {
    if (targetPath && fs.existsSync(targetPath)) {
      return shell.openPath(targetPath);
    }
    return "";
  });

  ipcMain.handle("system:bluetooth-devices", (_ev, force: boolean) =>
    bluetoothService.listDevices(Boolean(force))
  );
  ipcMain.handle("system:bluetooth-clear", () => bluetoothService.clearDisconnectedRecords());

  ipcMain.handle("converter:status", () => converterService.getStatus());
  ipcMain.handle("converter:clear", () => converterService.clearRecent());
  ipcMain.handle("converter:to-pdf", (_ev, filePath: string) =>
    converterService.convertToPdf(filePath)
  );
  ipcMain.handle("converter:pdf-to-word", (_ev, filePath: string) =>
    converterService.convertPdfToWord(filePath)
  );
  ipcMain.handle("converter:inspect-pdf", (_ev, filePath: string) =>
    converterService.inspectPdf(filePath)
  );
  ipcMain.handle("converter:edit-pdf", (_ev, req: PdfEditRequest) =>
    converterService.editPdf(req)
  );

  ipcMain.handle("capture:recent", () => captureService.getRecent());
  ipcMain.handle("capture:screenshot", (_ev, mode: "fullscreen" | "area") =>
    captureService.takeScreenshot(mode)
  );
  ipcMain.handle("capture:pick-area", async () => {
    if (win && !win.isDestroyed()) win.setOpacity(0);
    try {
      return await pickAreaOverlay();
    } finally {
      if (win && !win.isDestroyed()) win.setOpacity(1);
    }
  });
  ipcMain.handle("capture:get-sources", async () => {
    const sources = await desktopCapturer.getSources({
      types: ["window", "screen"],
      thumbnailSize: { width: 320, height: 180 },
      fetchWindowIcons: false,
    });
    return sources.map((s) => ({
      id: s.id,
      name: s.name,
      displayId: s.display_id || "",
      thumbnailDataUrl: s.thumbnail.isEmpty() ? "" : s.thumbnail.toDataURL(),
    }));
  });
  ipcMain.handle(
    "capture:save-recording",
    (_ev, payload: { bytes: Uint8Array; width: number; height: number }) =>
      captureService.saveRecording(payload.bytes, payload.width, payload.height)
  );
  ipcMain.handle("capture:open-folder", (_ev, kind: "screenshots" | "recordings") =>
    captureService.openFolder(kind)
  );
}

app.whenReady().then(async () => {
  const userData = app.getPath("userData");
  const envFirebase = loadEnvFirebaseConfig(paths.appRoot);

  logger = new AppLogger(userData);
  logger.info("app", `Starting Media Island v${app.getVersion()}`);

  try {
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => {
      return permission === "media";
    });
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(permission === "media");
    });
  } catch {
    // ignore if session permission APIs unavailable
  }

  settingsStore = new SettingsStore(userData, envFirebase);
  const envPatch: Partial<AppSettings> = {};
  if (!settingsStore.get().groqApiKey && process.env.GROQ_API_KEY) {
    envPatch.groqApiKey = process.env.GROQ_API_KEY.trim();
  }
  if (!settingsStore.get().geminiApiKey && process.env.GEMINI_API_KEY) {
    envPatch.geminiApiKey = process.env.GEMINI_API_KEY.trim();
  }
  if (Object.keys(envPatch).length > 0) {
    settingsStore.update(envPatch);
  }
  security = new SecurityManager(settingsStore);
  sidecar = new SidecarSupervisor(paths.sidecarPath, logger);
  mediaCoordinator = new MediaCoordinator(sidecar, settingsStore);

  timersStore = new TimersStore(userData, (title, body) => {
    if (Notification.isSupported()) {
      new Notification({ title, body }).show();
    }
  });
  clipboardStore = new ClipboardStore(userData, settingsStore, safeStorage);
  notesStore = new NotesStore(userData);
  shelfStore = new ShelfStore(userData);
  weatherService = new WeatherService(
    userData,
    settingsStore,
    () => sidecar.getDeviceLocation(),
    (updated) => broadcastRenderer("settings:changed", updated)
  );
  screenTimeStore = new ScreenTimeStore(userData, sidecar, settingsStore);
  aiUsageService = new AiUsageService(settingsStore);
  aiAssistant = new AiAssistantService(settingsStore, executeAssistantAction, userData);
  bluetoothService = new BluetoothService(userData);
  converterService = new ConverterService(userData, async (html, outPath) => {
    const tmpWin = new BrowserWindow({
      show: false,
      width: 820,
      height: 1100,
      webPreferences: { sandbox: true, contextIsolation: true },
    });
    try {
      await tmpWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      const pdfBuf = await tmpWin.webContents.printToPDF({
        printBackground: true,
        pageSize: "A4",
      });
      fs.writeFileSync(outPath, pdfBuf);
    } finally {
      tmpWin.destroy();
    }
  });
  captureService = new CaptureService(() => win);
  aiAssistant.on("change", (history) => {
    broadcastRenderer("assistant:changed", history);
    pushRemoteSync();
  });
  aiAssistant.on("quota", (quota) => {
    broadcastRenderer("assistant:quota-changed", quota);
    pushRemoteSync();
  });
  setTimeout(() => {
    aiAssistant.refreshQuotaStatus().catch(() => {});
    weatherService.getWeather(false).catch(() => {});
  }, 1800);
  dropStore = new DropStore(app.getPath("downloads"));
  linksStore = new LinksStore(userData);
  currencyService = new CurrencyService(userData);

  lanServer = new LanServer({
    mobileDir: paths.mobileDir,
    stickersCatalogPath: paths.stickersCatalogPath,
    settingsStore,
    security,
    mediaCoordinator,
    dropStore,
    logger,
    onRemoteCommand: (c) => {
      handleRemoteCommand(c).catch(() => {});
    },
    getFullSyncState: () => buildFullSyncState(),
    getLatestScreenshot: () =>
      latestScreenshot
        ? {
            buffer: latestScreenshot.buffer,
            mimeType: latestScreenshot.mimeType,
            fileName: latestScreenshot.fileName,
          }
        : null,
  });

  firebaseSync = new FirebaseSyncService(security, logger, {
    onCommand: (c) => {
      handleRemoteCommand(c).catch(() => {});
    },
    onStatusChange: (status, message) => {
      broadcastRenderer("remote:status", { status, message });
    },
  });

  // Wire cross-component events
  mediaCoordinator.on("snapshot", (snap) => {
    broadcastRenderer("media:snapshot", snap);
    pushRemoteSync();
  });
  mediaCoordinator.on("fft", (bands) => {
    if (win && !win.isDestroyed()) win.webContents.send("media:fft", bands);
    const g = settingsStore.get().glow;
    if (glowWin && !glowWin.isDestroyed() && g.enabled && !g.sleepBlackout) {
      glowWin.webContents.send("media:fft", bands);
    }
    lanServer.broadcastFft(bands);
  });
  mediaCoordinator.on("extension_command", (cmd) => {
    lanServer.sendExtensionCommand(cmd);
  });

  sidecar.on("clipboard", (ev) => clipboardStore.ingestEvent(ev));
  timersStore.on("change", (snap) => {
    broadcastRenderer("timers:changed", snap);
    pushRemoteSync();
  });
  clipboardStore.on("change", (state) => {
    broadcastRenderer("clipboard:changed", state);
    pushRemoteSync();
  });
  notesStore.on("change", (notes) => {
    broadcastRenderer("notes:changed", notes);
    pushRemoteSync();
  });
  shelfStore.on("change", (shelves) => broadcastRenderer("shelf:changed", shelves));
  linksStore.on("change", (links) => broadcastRenderer("links:changed", links));
  dropStore.on("change", (drops) => {
    broadcastRenderer("drop:changed", drops);
    pushRemoteSync();
  });

  screenTimeStore.on("activity", (act) => {
    const hideFs = settingsStore.get().hideOnFullscreen;
    if (hideFs && act.isFullscreen && !isFullscreenAutoHidden && !isIslandHiddenByUser) {
      isFullscreenAutoHidden = true;
      win?.hide();
      mediaCoordinator.setIslandSurfaceState(false, false);
    } else if ((!hideFs || !act.isFullscreen) && isFullscreenAutoHidden && !isIslandHiddenByUser) {
      isFullscreenAutoHidden = false;
      win?.showInactive();
      mediaCoordinator.setIslandSurfaceState(true, currentMode === "expanded");
    }
  });

  screenTimeStore.on("change", (sum) => broadcastRenderer("screentime:changed", sum));

  registerIpcHandlers();
  createNotchWindow();
  createTray();
  registerShortcuts();
  syncGlowWindow();

  sidecar.start();
  sidecar.setClipboardWatch(settingsStore.get().clipboardEnabled);
  screenTimeStore.start();
  lanServer.start();
  firebaseSync.connect(settingsStore.get().firebaseConfig, settingsStore.get().roomCode);

  // Light 2s telemetry poll + idle sleep blackout check
  setInterval(() => {
    refreshSystemStatus().catch(() => {});
    const autoMin = settingsStore.get().glow.autoSleepIdleMinutes;
    if (autoMin > 0) {
      const idleSec = powerMonitor.getSystemIdleTime();
      const shouldSleep = idleSec >= autoMin * 60;
      const g = settingsStore.get().glow;
      if (shouldSleep !== g.sleepBlackout) {
        const updated = settingsStore.update({ glow: { ...g, sleepBlackout: shouldSleep } });
        syncGlowWindow();
        broadcastRenderer("settings:changed", updated);
      }
    }
  }, 2000);

  // Refresh audio devices every 10s
  refreshAudioDevices().catch(() => {});
  setInterval(() => {
    refreshAudioDevices().catch(() => {});
  }, 10_000);

  powerMonitor.on("lock-screen", () => {
    broadcastRenderer("screen-locked", true);
  });
  powerMonitor.on("unlock-screen", () => {
    broadcastRenderer("screen-locked", false);
  });

  // Auto-updater check (silently skips when offline or no GitHub Release exists yet)
  if (app.isPackaged) {
    try {
      autoUpdater.on("error", (err) => {
        logger.warn("updater", "Auto-update check skipped", { error: err?.message || String(err) });
      });
      autoUpdater.autoDownload = true;
      autoUpdater.checkForUpdatesAndNotify().catch(() => {});
    } catch {
      // ignore offline
    }
  }
});

app.on("second-instance", () => {
  showNotchWindow();
  win?.focus();
});

app.on("before-quit", async () => {
  globalShortcut.unregisterAll();
  screenTimeStore?.stop();
  timersStore?.dispose();
  sidecar?.stop();
  lanServer?.stop();
  await firebaseSync?.cleanup();
});

app.on("window-all-closed", () => {
  // Stay running in system tray unless user explicitly quits
});
