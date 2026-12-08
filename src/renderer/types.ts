import type {
  AudioDevice,
  BluetoothDevice,
  GlowConfig,
  MediaSession,
  ModuleId,
  PinnedApp,
  SystemStatus,
} from "@shared/protocol";

export interface MediaSnapshot {
  active: MediaSession | null;
  sessions: MediaSession[];
  pinnedSessionId: string | null;
  hasAnySource: boolean;
  fftActive: boolean;
}

export interface StickerEntry {
  id: string;
  name: string;
  category: string;
  svg: string;
}

export interface IslandApi {
  setSurfaceState(payload: {
    mode: "collapsed" | "compact" | "expanded" | "hidden";
    width: number;
    height: number;
    activeModule?: string;
  }): void;
  moveByDelta(dx: number, dy: number): void;
  snapToTopCenter(): Promise<any>;
  hideIsland(): Promise<void>;
  showIsland(): Promise<void>;
  openSettings(tab?: string): Promise<void>;
  openExternal(url: string): Promise<boolean>;
  openPath(targetPath: string): Promise<string>;
  setContentProtection(enabled: boolean): Promise<boolean>;
  showNotification(title: string, body: string): void;
  getAppInfo(): Promise<any>;
  listDisplays(): Promise<Array<{ id: number; label: string; bounds: any; scaleFactor: number; primary: boolean }>>;
  pickFiles(multi?: boolean): Promise<string[]>;
  startDrag(filePath: string): void;

  getSettings(): Promise<any>;
  updateSettings(patch: Record<string, unknown>): Promise<any>;
  rotateRoomCode(): Promise<any>;
  revokeDevice(deviceId: string): Promise<any>;
  getPairingInfo(): Promise<any>;
  exportSettings(): Promise<{ saved: boolean; path?: string }>;
  importSettings(): Promise<{ imported: boolean; settings?: any }>;
  exportDiagnostics(): Promise<{ saved: boolean; path?: string }>;
  runSourceHealthCheck(): Promise<any>;

  getMediaSnapshot(): Promise<MediaSnapshot>;
  mediaControl(cmd: string, sessionId?: string, value?: unknown): Promise<boolean>;
  selectMediaSource(sessionId: string | null): Promise<MediaSnapshot>;

  getSystemStatus(): Promise<SystemStatus>;
  setVolume(level: number): Promise<boolean>;
  setMute(muted: boolean): Promise<boolean>;
  setBrightness(level: number): Promise<boolean>;
  listAudioDevices(): Promise<AudioDevice[]>;
  setAudioDevice(deviceId: string): Promise<boolean>;
  listBluetoothDevices(force?: boolean): Promise<BluetoothDevice[]>;
  clearBluetoothRecords(): Promise<BluetoothDevice[]>;
  systemPower(action: "lock" | "sleep" | "shutdown" | "restart"): Promise<boolean>;
  launchPinnedApp(appId: string): Promise<boolean>;
  resolveAppIcons(): Promise<Record<string, string>>;
  captureScreenshot(): Promise<{ id: string; capturedAt: number; width: number; height: number; previewDataUrl: string } | null>;

  setGlowConfig(patch: Partial<GlowConfig>): Promise<GlowConfig>;
  loadStickersCatalog(): Promise<{ categories?: Record<string, { label: string }>; stickers: StickerEntry[] }>;

  timersGet(): Promise<any>;
  timersAction(payload: Record<string, unknown>): Promise<any>;

  clipboardGet(): Promise<any>;
  clipboardSetPaused(paused: boolean): Promise<boolean>;
  clipboardTogglePin(id: string): Promise<any>;
  clipboardDelete(id: string): Promise<any>;
  clipboardClear(all?: boolean): Promise<any>;
  clipboardCopyItem(id: string): Promise<boolean>;

  notesList(): Promise<any[]>;
  notesCreate(title: string, body: string): Promise<any>;
  notesUpdate(id: string, patch: Record<string, unknown>): Promise<any>;
  notesDelete(id: string): Promise<any[]>;

  weatherGet(force?: boolean): Promise<any>;
  weatherSearch(q: string): Promise<any[]>;
  weatherDetectLocation(): Promise<any>;

  currencyGet(force?: boolean): Promise<any>;

  linksGet(): Promise<any>;
  linksSetEngine(id: string): Promise<any>;
  linksAddEngine(name: string, urlTemplate: string): Promise<any>;
  linksAddSaved(url: string, title?: string): Promise<any>;
  linksRemoveSaved(id: string): Promise<any>;

  shelfList(): Promise<any[]>;
  shelfCreate(name: string, mode: "reference" | "copy"): Promise<any>;
  shelfSetMode(id: string, mode: "reference" | "copy"): Promise<any[]>;
  shelfAddFiles(id: string, paths: string[]): Promise<any[]>;
  shelfRemoveItem(id: string, itemId: string): Promise<any[]>;
  shelfClear(id: string): Promise<any[]>;
  shelfDelete(id: string): Promise<any[]>;

  screentimeGet(): Promise<any>;
  screentimeResetToday(): Promise<any>;

  dropList(): Promise<any[]>;
  dropOfferPc(paths: string[]): Promise<{ added: any[]; rejected: string[] }>;
  dropRemove(id: string): Promise<any[]>;
  dropOpenFolder(): Promise<string>;

  aiUsageGet(force?: boolean): Promise<any>;

  assistantGetHistory(): Promise<any[]>;
  assistantSend(payload: { prompt?: string; audioBase64?: string; audioMime?: string }): Promise<any>;
  assistantClear(): Promise<any[]>;
  assistantGetQuota(): Promise<any>;
  assistantRefreshQuota(): Promise<any>;

  converterStatus(): Promise<{ engine: string; recent: any[] }>;
  converterClear(): Promise<any[]>;
  converterToPdf(filePath: string): Promise<any>;
  converterPdfToWord(filePath: string): Promise<any>;
  converterInspectPdf(filePath: string): Promise<{ filePath: string; fileName: string; pageCount: number; sizeBytes: number }>;
  converterEditPdf(req: Record<string, unknown>): Promise<any>;

  captureRecent(): Promise<any[]>;
  captureTakeScreenshot(mode: "fullscreen" | "area"): Promise<any>;
  capturePickArea(): Promise<{
    x: number;
    y: number;
    width: number;
    height: number;
    displayId: number;
    displayBounds: { x: number; y: number; width: number; height: number };
    scaleFactor: number;
  } | null>;
  captureGetSources(): Promise<Array<{ id: string; name: string; displayId: string; thumbnailDataUrl: string }>>;
  captureSaveRecording(payload: { bytes: Uint8Array; width: number; height: number }): Promise<any>;
  captureOpenFolder(kind: "screenshots" | "recordings"): Promise<void>;

  on(channel: string, listener: (payload: any) => void): () => void;
}

declare global {
  interface Window {
    island: IslandApi;
  }
}

export type { ModuleId, PinnedApp, AudioDevice, BluetoothDevice, GlowConfig, MediaSession, SystemStatus };
