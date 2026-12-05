# Media Island v2.0 — Engineering Architecture & Phased Plan (`PLAN.md`)

---

## 1. Strategic Architecture & Key Decisions

### Decision 1: Native Sidecar Stack (Rust vs .NET 8 vs .NET Framework 4.x `csc.exe`)
- **Options Evaluated:**
  1. **Node-WinRT (`@nodert-*`)**: Deprecated/unmaintained, frequently breaks on Electron N-API/ABI bumps (Electron 33+), lacks WASAPI loopback FFT. **Rejected.**
  2. **C# .NET Framework 4.x (`csc.exe`)**: Available on host, but requires brittle `Windows.winmd` + WinRT COM interop adapters, high CLR startup overhead, and complex P/Invoke for WASAPI loopback + FFT. **Rejected.**
  3. **C# .NET 8/9 NativeAOT**: Clean `GlobalSystemMediaTransportControlsSessionManager`, but `.NET SDK` is not installed on the build machine and Self-Contained `.NET` adds ~30–65 MB.
  4. **Rust Native Sidecar (`native/media-island-core`) — RECOMMENDED:**
     - `rustc 1.100.0` & `cargo 1.100.0` are **already installed and ready** on the machine, and `windows-latest` GitHub Actions runners include Rust by default.
     - Microsoft's official `windows` crate provides first-class typed bindings for **WinRT GSMTC (`Windows::Media::Control`)**, **WASAPI Loopback (`IAudioClient` / `IAudioCaptureClient`)**, **Core Audio (`IAudioEndpointVolume`, `IPolicyConfig` audio device switching)**, **Win32 Clipboard Listener (`AddClipboardFormatListener` + format inspection)**, **Foreground Window + Idle Time (`GetForegroundWindow` + `GetLastInputInfo`)**, **Power/Battery (`GetSystemPowerStatus`)**, **WLAN/Network (`WlanQueryInterface` / `GetIfTable2`)**, and **PDH/NtQuery CPU/RAM/Disk metrics**.
     - Compiles into a single static/lean `media-island-core.exe` (~2–4 MB), ~4–8 MB RAM, **0 subprocess spawn overhead**, event-driven `< 1 ms` latency over **stdio NDJSON**.

### Decision 2: UI Stack (React + TypeScript + Vite + Motion vs Vanilla HTML/JS)
- **Recommendation: Migrate Desktop Renderer (`src/renderer/`) and Mobile PWA (`mobile/`) UI to TypeScript + React 18 + Vite + `motion/react` (Framer Motion) + Lucide Icons + Zod.**
- **Justification (per project criteria):**
  - Expanding from 3 tiny tabs to **14 lazy-loaded modules** + reorderable Dock + drag-and-drop File Shelf + live sparkline charts + Searchable Clipboard/Notes/AI Dashboards inside a monolithic 1,300-line `index.html` is unmaintainable and violates the `< 1% idle CPU` + lazy-load mandate.
  - With Vite + `React.lazy()`: when the notch is **collapsed**, only the ~40 KB shell + lightweight idle widget mounts; clicking/hovering or pressing `Alt+1..Alt+N` dynamically loads only the active module bundle.
  - Framer Motion (`motion/react`) animates exclusively `transform` and `opacity` on the GPU with physics springs, supporting `prefers-reduced-motion` and a custom "Reduced Motion" toggle.
  - **Strict TypeScript + Zod** shared schemas (`packages/shared` or `src/shared/`) eliminate IPC/WS/Firebase payload drift and protect against untrusted mobile inputs.

### Decision 3: Local Data Persistence
- **Local JSON Atomic Store + Append-Only Daily Logs** (or `better-sqlite3` if zero-rebuild prebuilds work cleanly, otherwise **Versioned Atomic JSON + Binary Asset Cache + DPAPI Encrypted Store** for Clipboard/Notes/Screen Time):
  - Zero native Node addon ABI breakage across Electron updates if we keep heavy native OS calls inside the Rust sidecar and use Node's built-in `fs` + Electron `safeStorage` (Windows DPAPI) for encrypting sensitive clipboard history at rest!
  - Let's use **Electron `safeStorage` + structured atomic JSON/NDJSON stores** under `%APPDATA%/media-island/data/`: zero native `.node` rebuild headaches on Electron upgrades, fast incremental appends for Screen Time & Clipboard, and OS-backed DPAPI encryption at rest.

---

## 2. Target Architecture Diagram

```text
+-------------------------------------------------------------------------+
|                    RUST NATIVE SIDECAR (media-island-core.exe)          |
|  Persistent daemon spawned & supervised by Electron Main (auto-restart) |
|  Transport: Bidirectional Length-Safe NDJSON over stdin/stdout          |
|                                                                         |
|  1. GSMTC Engine       : Multi-session WinRT watcher + artwork cache    |
|  2. WASAPI Audio/FFT   : Loopback capture -> 48-band FFT (only active)  |
|  3. System Telemetry   : CPU/RAM/Disk, Network SSID/speed, Battery,     |
|                          Default Audio Output List & Switching          |
|  4. Clipboard Watcher  : AddClipboardFormatListener + PM Privacy Filter |
|  5. ScreenTime Sensor  : Active HWND/Exe + GetLastInputInfo idle gate   |
|  6. Fullscreen Sensor  : Foreground fullscreen detection (D3D/Video)    |
+------------------------------------+------------------------------------+
                                     | stdin / stdout NDJSON
                                     v
+-------------------------------------------------------------------------+
|              ELECTRON MAIN PROCESS (src/main/ - TypeScript)             |
|  - SidecarSupervisor (backoff restart, crash logs)                      |
|  - MediaSessionCoordinator (priority, ignore-list, timeline interp)     |
|  - ModuleRegistry & StoreManager (DPAPI encrypted clipboard, notes,     |
|    timers, shelves, screen-time rollups, weather/currency caches)       |
|  - Local AI Log Reader (~/.codex/sessions, ~/.claude/projects)          |
|  - WindowManager (Notch BrowserWindow, GlowWindow, SettingsWindow)      |
|  - Auth & Security Gateway (LAN HTTP/WS + Firebase RTDB + Zod schemas)  |
+----+-------------------------------+-------------------------------+----+
     | ContextBridge (Zod-typed)     | Optional Fallback             | WSS/HTTPS + Firebase
     v                               v                               v
+-----------------------------+  +--------------------+   +----------------------+
| RENDERER (React + TS + Vite)|  | /extension (MV3)   |   | /mobile PWA (TS+Vite)|
| - NotchShell (Spring Motion)|  | Optional "Enhanced |   | - Media, System,     |
| - Lazy Modules (1..14)      |  | Mode" toggle only  |   |   Timers, Clipboard, |
| - Reorderable Dock & Hotkeys|  | (web seek/metadata |   |   Notes, Drop, Power |
| - Custom Icon Set (Lucide)  |  |  when app omits)   |   | - Per-device Token   |
+-----------------------------+  +--------------------+   +----------------------+
```

---

## 3. GSMTC Sidecar Design (`media-island-core`)

### Capabilities & Event Stream
- **Session Tracking:** Subscribes to `GlobalSystemMediaTransportControlsSessionManager.SessionsChanged` plus per-session `MediaPropertiesChanged`, `PlaybackInfoChanged`, `TimelinePropertiesChanged`.
- **Per-Session Payload:**
  - `sessionId` (AUMID + stable hash), `appId` (e.g., `Spotify.exe`, `chrome.exe`, `msedge.exe`, `firefox.exe`, `vlc.exe`), `appName`, `appIconDataUrl` (extracted once per AUMID/exe and cached on disk).
  - `title`, `artist`, `album`, `artworkHash` (thumbnail `IRandomAccessStreamWithContentType` downscaled to `256x256` PNG/JPEG and cached in `%TEMP%/media-island-art/{hash}.jpg`, passed as `file://` or cached data URL — never re-transferred on timeline ticks!).
  - `status` (`playing` | `paused` | `stopped` | `closed` | `changing`), `playbackType` (`music` | `video` | `image` | `unknown`).
  - `positionSec`, `durationSec`, `startSec`, `endSec`, `lastUpdatedUtcMs` (for smooth 60fps local interpolation in Electron).
  - `controlsSupported`: `{ play, pause, next, prev, seek, shuffle, repeat }`, `shuffleActive`, `repeatMode`.
- **Multi-Source Priority Rules (in Main Process):**
  1. Exclude sessions in `settings.media.ignoredApps`.
  2. If user pinned/selected a session chip manually (and it is still active), prefer it while playing or paused briefly.
  3. Otherwise rank: `Currently Playing` > `User Priority List` > `Most Recently Playing Timestamp` > `Paused`.
- **Explicit Edge-Case Handling:**
  - **Live streams / no timeline:** When `endTime == 0` or `duration <= 0`, show `LIVE` badge and disable seek scrub.
  - **Missing artwork:** Fallback chain: cached track art -> extracted executable/UWP app icon -> deterministic accent gradient + note icon.
  - **Ads / Generic browser titles:** Filter/tag `"Advertisement"` or empty titles cleanly without wiping the previous artwork abruptly; handle browser generic titles (`"Chrome"`, `"Edge"`).
  - **Tab closed / Handoff:** `SessionsChanged` triggers immediate failover to next active session or clean collapse/idle transition.
  - **Timeline Drift:** Renderer interpolates `positionSec + (now - lastUpdatedUtcMs)/1000` only while `playing === true` and `expanded === true`, resyncing whenever `TimelinePropertiesChanged` arrives.
- **WASAPI Loopback FFT:**
  - Sidecar opens default render endpoint in `AUDCLNT_STREAMFLAGS_LOOPBACK`, computes Hann-windowed 48-band logarithmic FFT (`20 Hz – 16 kHz`), applies asymmetric attack/decay smoothing, and emits `{ type: "fft", bands: number[48] }` **only while** `fftEnabled` is `true` (set by main process ONLY when island is expanded + visible + audio playing). Zero CPU when collapsed or silent.
- **Role of `/extension`:** Strictly **OPTIONAL Enhanced Mode** (off/unrequired by default). Documents what it adds when installed (e.g., Firefox/Chrome legacy sites that fail to hook Windows MediaSession, or per-tab artwork when a player withholds GSMTC thumbnails). First-run check verifies Windows version (`>= 10.0.19041`) and sidecar health without requiring Chrome.

---

## 4. Module Plugin Architecture & IPC Protocol

### Plugin Contract (`src/shared/module-types.ts`)
Every module lives in `src/renderer/modules/<module-id>/` and `src/main/modules/<module-id>.ts`:
```ts
export interface IslandModuleManifest {
  id: ModuleId;           // 'home' | 'media' | 'system' | 'clipboard' | 'notes' | 'timers' | 'shelf' | 'drop' | 'weather' | 'clock' | 'units' | 'links' | 'screentime' | 'ai-usage'
  name: string;
  icon: string;           // Lucide icon identifier
  defaultShortcut: string; // e.g. 'Alt+1' .. 'Alt+9'
  defaultEnabled: boolean;
  supportsCompactActivity?: boolean;
}
```
- Main process lazily initializes module stores on first access (except background sensors configured enabled, like Clipboard / Screen Time / Active Timers).
- Typed IPC channel convention: `mod:<moduleId>:<action>` (request/response via `ipcMain.handle`) and `mod:<moduleId>:event` (diffs pushed to renderer only while visible/subscribed).

### Desktop <-> Mobile Message Protocol (`src/shared/protocol.ts`, Zod-validated)
- **Authentication / Pairing Envelope:**
  - Room ID: `128-bit` cryptographically random URL-safe token (`crypto.randomBytes(16).toString('base64url')`).
  - Per-device Pairing Token: QR payload carries `?room=<roomId>&pair=<oneTimeSecretOrDeviceKey>`. Device registers `{ deviceId, deviceName, tokenHash, pairedAt, lastSeen }` under `rooms/{roomId}/devices/{deviceId}` (with single-active-session lock OR explicit multi-device revoke list in desktop Settings).
  - Every incoming command from LAN WS or Firebase RTDB must pass `RemoteCommandSchema.safeParse(msg)` and match a valid `deviceId` + `deviceToken` before executing!
  - `launchApp` is **restricted** strictly to `appId`s present in `settings.pinnedApps` (no arbitrary paths/commands from phone!).
  - Rate limit: sliding window per `deviceId` (e.g., max 20 commands/sec, burst 5 for power actions).
- **Tightened `database.rules.json`:**
  - Disable root read/write; disable wildcard room listing; require structured validation (`$roomId` children typed/length-bounded, `command` requires valid `deviceId`, `token`, `cmd`, `ts` match, and `activeDevice` lock enforcement).

---

## 5. Data Stores & Settings Migration Plan

- **Migration (`v1.3.1` -> `v2.0.0`)**:
  - On first launch, read `%APPDATA%/media-island/settings.json`.
  - Backup old file to `settings.v1.bak.json`.
  - Preserve `accentColor`, `roomCode` (or prompt/allow one-click upgrade to high-entropy token if legacy short format), `currentSticker`, `timeFormat`, `glow`, `pinnedApps`, `customPosition`.
  - Add new structured sections with safe defaults: `shell` (idleStyle: `'eyes' | 'wave' | 'clock' | 'none'`, openOn: `'hover' | 'click'`, fullscreenBehavior: `'hide' | 'always'`, monitorId, shortcuts), `dock` (ordered module IDs, hidden modules), `media` (priorityApps, ignoredApps, vinyl3d, enhancedExtensionMode), `privacy` (clipboardEnabled, ignorePasswordManagers, clipboardMaxItems, clipboardRetentionDays, screenTimeEnabled, screenTimeExcludedApps), `modules` (weatherCity/unit, dailyScreenTimeLimitMin, aiBudgetUsd, timers config).

---

## 6. Phased Roadmap & Acceptance Criteria

| Phase | Scope | Acceptance Criteria |
| :--- | :--- | :--- |
| **Phase 0 (Done)** | Repo audit, baseline metrics, `ANALYSIS.md` | Full codebase read, baseline recorded (`4.56–5.33%` CPU), `ANALYSIS.md` committed/written. |
| **Phase 1 (Current)** | Architecture, schemas, Rust sidecar + Stack plan (`PLAN.md`) | `PLAN.md` approved by user; max 5 blocking questions answered. |
| **Phase 2** | **Extension-Free Media (Priority #1)**: Rust GSMTC + WASAPI FFT sidecar, supervisor, multi-session switcher, artwork cache, timeline interp, mobile sync protocol, first-run check | All media sources (Chrome YT/Spotify Web/YT Music, Edge, Firefox, Spotify Desktop, VLC) work with **extension completely uninstalled**; live FFT waveform when expanded & playing; < 1% idle CPU. |
| **Phase 3** | **Notch Shell, Motion & Dock**: React+TS+Vite+Motion shell, idle modes (eyes/wave/clock/none), spring morph, reorderable Dock + `+` menu, `Alt+1..9` & global hotkeys, DPI/multi-monitor/fullscreen auto-hide, click-through transparency, new Settings UI | Zero bounding-box shadow artifacts, smooth 60/120fps transitions, true click-through when collapsed, all shortcuts & dock customization persisted, startup <= 1s. |
| **Phase 4** | **14 Modules** (in exact order): Home -> System -> Timers -> Clipboard -> Notes -> Weather -> Clock -> Units -> Links -> File Shelf -> Screen Time -> Drop -> AI Coding | Lazy-loaded chunks; Privacy filters on Clipboard (`ExcludeClipboardContentFromMonitorProcessing`); Screen Time pauses on lock/idle; File Shelf `startDrag` out; Drop over LAN WS + Firebase fallback; Open-Meteo + cached Currency; real `.codex`/`.claude` JSONL parsing. |
| **Phase 5** | **Mobile PWA Upgrade & Security Hardening**: Full remote UI (Media, System/Output Device, Timers, Clipboard, Notes, Drop Files, Power actions), QR pairing + device revocation, Zod validation, tightened `database.rules.json` | Secondary unauthorized devices blocked; strict Zod command whitelist; arbitrary `launchApp` injection impossible; LAN+Cloud seamless failover. |
| **Phase 6** | **Polish, CI/CD, Docs & Release**: Accessibility (`reduced-motion`, keyboard nav), import/export settings, onboarding, `electron-updater` + GitHub Releases, tests (unit + sidecar smoke + QA checklist), README/CHANGELOG/ARCHITECTURE, remove binary `.exe`s from git history/working tree & upload to GitHub Release, before/after perf report | Green CI (`lint`, `typecheck`, `test`, `build:win`); clean NSIS installer uploaded to GitHub Releases; verified before/after < 1% idle CPU report. |

---

## 7. Key Risks & Mitigations

1. **UWP/Electron Window Z-Order vs Fullscreen Games:** Exclusive fullscreen D3D games cannot be overlaid safely without causing flicker; borderless windowed fullscreen works. *Mitigation:* Rust sidecar detects fullscreen foreground windows (`SHQueryUserNotificationState` / window rect check) and defaults to auto-hiding the notch during fullscreen apps/games.
2. **Audio Output Device Switching on Windows:** Requires undocumented COM `IPolicyConfig` interface (`CLSID_CPolicyConfigClient`). *Mitigation:* Implement behind a defensive COM wrapper in Rust with clear fallback/status message if unsupported on future builds.
3. **Click-through on Transparent Notch Window:** Using `{ forward: true }` caused cursor lag in v1.3.1. *Mitigation:* Size the BrowserWindow dynamically OR use a tiny `mouseenter` region / Win32 hit-testing (`WM_NCHITTEST` or polling cursor only when near top-edge pill rect at low frequency — zero global mouse hook!) so transparent borders are 100% click-through with **zero cursor lag**.
4. **Firebase Storage vs RTDB for Drop Module:** Free Spark plan / rules limits for binary files. *Mitigation:* Prefer direct LAN HTTP/WebSocket chunked streaming (unlimited fast local speed, zero cloud quota) and enforce strict size cap + auto-expiry for cloud relay fallback.

---

## 8. Questions Before Starting Phase 2 (Max 5)

1. **Unidentified Dock Icon (Item 15):** You mentioned there is one more icon between **Links** and **Screen Time** in your reference screenshots (you didn't attach the 14 images in this turn, only mentioned them). Would you like me to make that **Quick Actions / Snippets** (or skip it), or would you like to share what it is / attach the screenshots before Phase 3/4?
2. **UI Redesign Stack Approval:** Do you approve migrating the Desktop UI (`app/`) and Mobile PWA (`mobile/`) to **TypeScript + React + Vite + Framer Motion (`motion/react`) + Lucide Icons** for Phase 2/3+, while keeping all existing features (accent color, QR pairing, vinyl stickers, neon edge glow, blackout sleep, pinned apps)?
3. **Rust Native Sidecar Approval:** Your machine already has **Rust 1.100 (`cargo` / `rustc`)** installed! Do you approve building the new native Windows core (`media-island-core.exe` for GSMTC multi-session media, WASAPI loopback FFT, audio output switching, clipboard listener, and screen-time sensor) in **Rust** instead of `.NET Framework 4.x`?
4. **Firebase Room Security & Legacy Compatibility:** Tightening `database.rules.json` and switching to high-entropy room IDs + per-device pairing tokens will require existing phones to scan the new QR code once after upgrading to v2.0. Is that one-time re-pair acceptable?
5. **Cleanup of Committed `.exe` Binaries in Git:** Currently `app/release/*.exe` (~408 MB across v1.0.0–v1.3.1) is committed inside the repository. For Phase 2/6, should I remove `.exe` binaries from git tracking and distribute installers exclusively via **GitHub Releases** (built automatically by `.github/workflows/release.yml`)?
