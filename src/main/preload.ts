import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("island", {
  // Shell & window lifecycle
  setSurfaceState: (payload: {
    mode: "collapsed" | "compact" | "expanded" | "hidden";
    width: number;
    height: number;
    activeModule?: string;
  }) => ipcRenderer.send("shell:surface-state", payload),
  moveByDelta: (dx: number, dy: number) => ipcRenderer.send("shell:move-delta", { dx, dy }),
  snapToTopCenter: () => ipcRenderer.invoke("shell:snap-top-center"),
  hideIsland: () => ipcRenderer.invoke("shell:hide"),
  showIsland: () => ipcRenderer.invoke("shell:show"),
  openSettings: (tab?: string) => ipcRenderer.invoke("shell:open-settings", tab),
  openExternal: (url: string) => ipcRenderer.invoke("shell:open-external", url),
  openPath: (targetPath: string) => ipcRenderer.invoke("shell:open-path", targetPath),
  setContentProtection: (enabled: boolean) =>
    ipcRenderer.invoke("shell:set-content-protection", enabled),
  showNotification: (title: string, body: string) => ipcRenderer.send("shell:notify", { title, body }),
  getAppInfo: () => ipcRenderer.invoke("shell:app-info"),
  listDisplays: () => ipcRenderer.invoke("shell:displays"),
  pickFiles: (multi?: boolean) => ipcRenderer.invoke("shell:pick-files", Boolean(multi)),
  startDrag: (filePath: string) => ipcRenderer.send("shelf:start-drag", filePath),

  // Settings & Pairing
  getSettings: () => ipcRenderer.invoke("settings:get"),
  updateSettings: (patch: Record<string, unknown>) => ipcRenderer.invoke("settings:update", patch),
  rotateRoomCode: () => ipcRenderer.invoke("settings:rotate-room"),
  revokeDevice: (deviceId: string) => ipcRenderer.invoke("settings:revoke-device", deviceId),
  getPairingInfo: () => ipcRenderer.invoke("settings:pairing-info"),
  exportSettings: () => ipcRenderer.invoke("settings:export"),
  importSettings: () => ipcRenderer.invoke("settings:import"),
  exportDiagnostics: () => ipcRenderer.invoke("settings:export-diagnostics"),
  runSourceHealthCheck: () => ipcRenderer.invoke("media:health-check"),

  // Media
  getMediaSnapshot: () => ipcRenderer.invoke("media:snapshot"),
  mediaControl: (cmd: string, sessionId?: string, value?: unknown) =>
    ipcRenderer.invoke("media:control", { cmd, sessionId, value }),
  selectMediaSource: (sessionId: string | null) =>
    ipcRenderer.invoke("media:select-source", sessionId),

  // System & Power
  getSystemStatus: () => ipcRenderer.invoke("system:status"),
  setVolume: (level: number) => ipcRenderer.invoke("system:set-volume", level),
  setMute: (muted: boolean) => ipcRenderer.invoke("system:set-mute", muted),
  setBrightness: (level: number) => ipcRenderer.invoke("system:set-brightness", level),
  listAudioDevices: () => ipcRenderer.invoke("system:audio-devices"),
  setAudioDevice: (deviceId: string) => ipcRenderer.invoke("system:set-audio-device", deviceId),
  listBluetoothDevices: (force?: boolean) =>
    ipcRenderer.invoke("system:bluetooth-devices", Boolean(force)),
  clearBluetoothRecords: () => ipcRenderer.invoke("system:bluetooth-clear"),
  systemPower: (action: "lock" | "sleep" | "shutdown" | "restart") =>
    ipcRenderer.invoke("system:power", action),
  launchPinnedApp: (appId: string) => ipcRenderer.invoke("system:launch-pinned", appId),
  resolveAppIcons: () => ipcRenderer.invoke("system:resolve-app-icons"),
  captureScreenshot: () => ipcRenderer.invoke("system:capture-screenshot"),

  // Glow
  setGlowConfig: (patch: Record<string, unknown>) => ipcRenderer.invoke("glow:update", patch),

  // Stickers catalog (lazy loaded on demand)
  loadStickersCatalog: () => ipcRenderer.invoke("stickers:catalog"),

  // Module IPC channels
  timersGet: () => ipcRenderer.invoke("timers:get"),
  timersAction: (payload: Record<string, unknown>) => ipcRenderer.invoke("timers:action", payload),

  clipboardGet: () => ipcRenderer.invoke("clipboard:get"),
  clipboardSetPaused: (paused: boolean) => ipcRenderer.invoke("clipboard:paused", paused),
  clipboardTogglePin: (id: string) => ipcRenderer.invoke("clipboard:pin", id),
  clipboardDelete: (id: string) => ipcRenderer.invoke("clipboard:delete", id),
  clipboardClear: (all?: boolean) => ipcRenderer.invoke("clipboard:clear", Boolean(all)),
  clipboardCopyItem: (id: string) => ipcRenderer.invoke("clipboard:copy-item", id),

  notesList: () => ipcRenderer.invoke("notes:list"),
  notesCreate: (title: string, body: string) => ipcRenderer.invoke("notes:create", { title, body }),
  notesUpdate: (id: string, patch: Record<string, unknown>) =>
    ipcRenderer.invoke("notes:update", { id, patch }),
  notesDelete: (id: string) => ipcRenderer.invoke("notes:delete", id),

  weatherGet: (force?: boolean) => ipcRenderer.invoke("weather:get", Boolean(force)),
  weatherSearch: (q: string) => ipcRenderer.invoke("weather:search", q),
  weatherDetectLocation: () => ipcRenderer.invoke("weather:detect-location"),

  currencyGet: (force?: boolean) => ipcRenderer.invoke("currency:get", Boolean(force)),

  linksGet: () => ipcRenderer.invoke("links:get"),
  linksSetEngine: (id: string) => ipcRenderer.invoke("links:set-engine", id),
  linksAddEngine: (name: string, urlTemplate: string) =>
    ipcRenderer.invoke("links:add-engine", { name, urlTemplate }),
  linksAddSaved: (url: string, title?: string) =>
    ipcRenderer.invoke("links:add-saved", { url, title }),
  linksRemoveSaved: (id: string) => ipcRenderer.invoke("links:remove-saved", id),

  shelfList: () => ipcRenderer.invoke("shelf:list"),
  shelfCreate: (name: string, mode: "reference" | "copy") =>
    ipcRenderer.invoke("shelf:create", { name, mode }),
  shelfSetMode: (id: string, mode: "reference" | "copy") =>
    ipcRenderer.invoke("shelf:set-mode", { id, mode }),
  shelfAddFiles: (id: string, paths: string[]) =>
    ipcRenderer.invoke("shelf:add-files", { id, paths }),
  shelfRemoveItem: (id: string, itemId: string) =>
    ipcRenderer.invoke("shelf:remove-item", { id, itemId }),
  shelfClear: (id: string) => ipcRenderer.invoke("shelf:clear", id),
  shelfDelete: (id: string) => ipcRenderer.invoke("shelf:delete", id),

  screentimeGet: () => ipcRenderer.invoke("screentime:get"),
  screentimeResetToday: () => ipcRenderer.invoke("screentime:reset-today"),

  dropList: () => ipcRenderer.invoke("drop:list"),
  dropOfferPc: (paths: string[]) => ipcRenderer.invoke("drop:offer-pc", paths),
  dropRemove: (id: string) => ipcRenderer.invoke("drop:remove", id),
  dropOpenFolder: () => ipcRenderer.invoke("drop:open-folder"),

  aiUsageGet: (force?: boolean) => ipcRenderer.invoke("ai-usage:get", Boolean(force)),

  assistantGetHistory: () => ipcRenderer.invoke("assistant:history"),
  assistantSend: (payload: { prompt?: string; audioBase64?: string; audioMime?: string }) =>
    ipcRenderer.invoke("assistant:send", payload),
  assistantClear: () => ipcRenderer.invoke("assistant:clear"),
  assistantGetQuota: () => ipcRenderer.invoke("assistant:quota"),
  assistantRefreshQuota: () => ipcRenderer.invoke("assistant:refresh-quota"),

  converterStatus: () => ipcRenderer.invoke("converter:status"),
  converterClear: () => ipcRenderer.invoke("converter:clear"),
  converterToPdf: (filePath: string) => ipcRenderer.invoke("converter:to-pdf", filePath),
  converterPdfToWord: (filePath: string) => ipcRenderer.invoke("converter:pdf-to-word", filePath),
  converterInspectPdf: (filePath: string) => ipcRenderer.invoke("converter:inspect-pdf", filePath),
  converterEditPdf: (req: Record<string, unknown>) => ipcRenderer.invoke("converter:edit-pdf", req),

  captureRecent: () => ipcRenderer.invoke("capture:recent"),
  captureTakeScreenshot: (mode: "fullscreen" | "area") => ipcRenderer.invoke("capture:screenshot", mode),
  capturePickArea: () => ipcRenderer.invoke("capture:pick-area"),
  captureGetSources: () => ipcRenderer.invoke("capture:get-sources"),
  captureSaveRecording: (payload: { bytes: Uint8Array; width: number; height: number }) =>
    ipcRenderer.invoke("capture:save-recording", payload),
  captureOpenFolder: (kind: "screenshots" | "recordings") =>
    ipcRenderer.invoke("capture:open-folder", kind),

  // Event subscriptions (cleanly return unsubscribe callbacks)
  on: (channel: string, listener: (payload: any) => void) => {
    const allowed = new Set([
      "media:snapshot",
      "media:fft",
      "system:status",
      "settings:changed",
      "glow:changed",
      "screen-locked",
      "timers:changed",
      "clipboard:changed",
      "notes:changed",
      "shelf:changed",
      "links:changed",
      "screentime:changed",
      "drop:changed",
      "shell:switch-module",
      "shell:toggle-expand",
      "shell:force-collapse",
      "shell:fullscreen-state",
      "remote:status",
      "assistant:changed",
      "assistant:quota-changed",
      "screenshot:changed",
    ]);
    if (!allowed.has(channel)) return () => {};
    const handler = (_event: unknown, payload: any) => listener(payload);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  },
});
