# Changelog

## [2.0.0] - 2026-12-06
### Major Upgrade — Extension-Free Media & Productivity Notch
- **Native Rust Sidecar (`native/media-island-core`)**:
  - Replaced C# `MediaIslandCore.exe` polling loop with a persistent Rust WinRT + Win32 + COM stdio NDJSON sidecar.
  - Added multi-session Windows GSMTC tracking (`GlobalSystemMediaTransportControlsSessionManager`), event-driven updates, 256×256 JPEG thumbnail caching, play/pause/next/prev/seek/shuffle/repeat, and Spotify command fallback.
  - Added 48-band logarithmic WASAPI loopback audio FFT with attack/decay smoothing, gated strictly when expanded and playing audio.
  - Added Core Audio output device enumeration & switching (`IPolicyConfig`), Wi-Fi SSID (`WlanQueryInterface`) + live network throughput (`GetIfTable2`), CPU/RAM/Disk/Battery telemetry, fullscreen auto-hide detection, foreground app + idle (`GetLastInputInfo`) tracking, and privacy-respecting clipboard monitoring (`ExcludeClipboardContentFromMonitorProcessing` & `CF_CLIPBOARD_VIEWER_IGNORE`).
- **Electron Main & Security (`src/main/`)**:
  - Strict TypeScript + Zod validation on all IPC and Mobile commands (`RemoteCommandSchema`).
  - Clean `v1.3.1 -> v2.0.0` settings migration preserving user settings with automatic `settings.v1.bak.json` backup.
  - 128-bit room codes, HMAC-hashed pairing tokens, device revocation, single-active-device lock, and rate limiting.
  - Tightened `database.rules.json` schema validation.
  - Fixed Windows click-through cursor lag by removing `setIgnoreMouseEvents(..., { forward: true })` and dynamically fitting compact/expanded bounds cleanly.
  - Integrated `electron-updater` GitHub Releases support and rotating diagnostics logs.
- **React Notch Shell & 15 Lazy-Loaded Modules (`src/renderer/`)**:
  - Migrated to React 19 + TypeScript + Vite 6 + `motion/react` spring animations + Lucide icons.
  - Fixed transparent shell corners (removed outer dark box shadow bleed).
  - Lazy-loaded 81-sticker SVG catalog (`stickers-catalog.json`, replacing eager 5.7 MB JS scripts).
  - Implemented Home, Media, System, Timers, Clipboard, Notes, Weather, Clock, Units, Links, File Shelf, Quick Actions, Screen Time, Drop, and AI Coding modules.
- **Mobile PWA (`src/mobile/`)**:
  - Rebuilt PWA remote in React + TypeScript with LAN WebSocket + Cloud Firebase SSE dual transport, audio device switcher, focus timer control, clipboard push, notes capture, LAN file Drop, and QR pairing.
- **Build & CI**:
  - Updated CI & Release GitHub Actions workflows with TypeScript checks, Vitest suite, Rust Cargo release build, Vite builds, and removed tracked `.exe` artifacts from git.
