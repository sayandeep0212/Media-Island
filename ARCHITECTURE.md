# Media Island v2.0.0 Architecture

## Process Topology
1. **Electron Main Process (`src/main/main.ts`)**:
   - Coordinates window lifecycles (`win` Notch overlay, `glowWin` Ambient Edge Glow / Blackout, `settingsWin` Configuration), global shortcuts, tray menu, `SettingsStore`, `SecurityManager`, and `SidecarSupervisor`.
   - Hosts 10 persistent module stores in `src/main/modules/` backed by `%APPDATA%/media-island/`.
   - Runs LAN HTTP + WebSocket server on port `47890` (`src/main/server.ts`) and Firebase Realtime Database client (`src/main/firebase-sync.ts`).
2. **Native Rust Sidecar (`native/media-island-core/src/`)**:
   - Runs as a supervised child process with stdio NDJSON messaging (`app/bin/media-island-core.exe`).
   - Eliminates PowerShell/C# startup overhead and reduces idle CPU to `< 1%`.
   - Exposes WinRT GSMTC multi-session media events, Core Audio volume/devices, WASAPI loopback FFT, Win32 clipboard events (honoring password manager ignore formats), network throughput/SSID, battery, and idle/fullscreen sensors.
3. **Electron Renderer (`src/renderer/`)**:
   - Built with Vite + React 19 + `motion/react` + `lucide-react`.
   - Shell component (`NotchShell.tsx`) lazy-loads each module via `React.lazy()` on demand so inactive modules carry zero initial parse cost.
4. **Mobile PWA (`src/mobile/`)**:
   - Compiled via Vite into `mobile/` (Firebase Hosting) and synced to `app/mobile/` (LAN HTTP server).
   - Connects first via LAN WebSocket (`ws://<host>:47890`) for `<5ms` FFT & chunked File Drop, with transparent Firebase RTDB SSE fallback when off-LAN.

## Security Boundaries
- `contextIsolation: true`, `nodeIntegration: false`, typed preload bridge in `src/main/preload.ts`.
- All mobile commands validated against strict `RemoteCommandSchema` (Zod); `launchPinnedApp` accepts pinned app IDs only, preventing arbitrary command execution.
- Clipboard history encrypted at rest on Windows via Electron `safeStorage` (DPAPI) and skips items flagged with `ExcludeClipboardContentFromMonitorProcessing` or `CF_CLIPBOARD_VIEWER_IGNORE`.
- Settings migration copies legacy `settings.json` to `settings.v1.bak.json` before upgrading to schema v2.
