# Media Island — Phase 0 Deep Technical Analysis

Generated on: 2026-12-05
Repository: `sayandeep0212/Media-Island` (local workspace on `main` @ `cf07282`)

---

## 1. Repository Inventory & Project Structure

| Area | Files | Purpose |
| :--- | :--- | :--- |
| Root / Build | `package.json`, `package-lock.json`, `.env.example`, `.gitignore`, `.gitattributes`, `LICENSE`, `README.md` | Root sticker build orchestration (`stick-it-up`), licensing, git config |
| Desktop Main (`app/`) | `main.js` (1,031 lines), `preload.js` (40 lines), `firebase-sync.js` (259 lines), `system-controls.js` (161 lines), `package.json` | Electron v33 main process, HTTP+WS server (`0.0.0.0:47890`), Firebase RTDB relay, settings & tray, subprocess wrapper |
| Desktop Native Core (`app/bin/`) | `MediaIslandCore.cs` (274 lines), `MediaIslandCore.exe` (12,800 B) | `.NET Framework 4.x` (`csc.exe`) CLI helper for volume (Core Audio), WMI brightness, keybd/WM_APPCOMMAND media keys, Spotify window title scraping, `Process.Start` launcher |
| Desktop Renderer (`app/`) | `index.html` (1,300 lines), `settings.html` (1,097 lines), `glow.html` (471 lines), `stickers.js` (5.75 MB, 81 SVGs), `icon.png` | Dynamic Island pill UI, Settings window, fullscreen Neon Edge Glow & Blackout overlay |
| Browser Extension (`extension/`) | `manifest.json` (MV3, v1.3.1), `background.js` (88 lines), `content.js` (88 lines), `icon{16,48,128}.png` | Scrapes `<video>/<audio>` & `navigator.mediaSession` from browser tabs and sends state/commands over `ws://127.0.0.1:47890` |
| Mobile PWA (`mobile/` & `app/mobile/`) | `index.html` (536 lines), `app.js` (1,137 lines), `style.css` (1,759 lines), `stickers-data.js` (5.74 MB), `manifest.json`, `firebase-config.example.json`, `icon-{192,512}.png` | Companion PWA hosted on Firebase (`media-island.web.app`) and duplicated inside `app/mobile/` for local HTTP serving |
| Firebase Config | `firebase.json`, `.firebaserc`, `database.rules.json` | Hosting (`public: "mobile"`), RTDB security rules |
| CI/CD | `.github/workflows/ci.yml`, `.github/workflows/release.yml` | `node -c` syntax checks, `generate-stickers`, Windows NSIS installer build & GitHub Release upload |
| Scripts (`scripts/`) | `generate-stickers.js`, `build_catalog_json.js`, `stickers-catalog.json` (5.74 MB), `validate_stickers.js`, `embed-stickers-html.js`, `export-mobile-stickers.js`, `build-demo.js`, `patch-installed-asar.js` | Sticker generation/validation pipeline and legacy/utility scripts |
| Committed Installers (`app/release/`) | `Media Island Setup 1.0.0.exe`, `1.2.0.exe`, `1.3.0.exe`, `1.3.1.exe` (~100–108 MB each, ~408 MB total) + `.blockmap` files | Prebuilt NSIS installers checked into git / Git LFS |

---

## 2. Current Architecture Diagram

```text
+-----------------------+         +-----------------------------------------------+
|   Browser Tabs        |         |             Windows OS / Desktop              |
| (Chrome / Edge, etc.) |         |                                               |
|  extension/content.js |         |  Spotify Desktop Window Title + Hardware Keys |
+-----------+-----------+         |  Core Audio (Volume) + WMI (Brightness)       |
            | chrome.runtime      +-----------------------+-----------------------+
            v                                             ^
+-----------------------+                                 | execFile() every 1200ms
| extension/            |                                 | (short-lived CLI spawn)
|   background.js       |                                 v
+-----------+-----------+                   +-------------+-------------+
            | ws://127.0.0.1:47890          | app/bin/MediaIslandCore.exe|
            | (JSON state & cmd)            +-------------+-------------+
            v                                             ^
+---------------------------------------------------------+-----------------------+
|                        app/main.js (Electron Main Process)                      |
|  - Single-instance lock, Tray, BrowserWindows (win, glowWin, settingsWin)       |
|  - HTTP static server (:47890 serving app/mobile) + WebSocketServer (:47890)    |
|  - In-memory state: settings (userData/settings.json), lastMediaState, clients  |
|  - app/firebase-sync.js <-> Firebase RTDB (rooms/{roomCode}/...)                |
+-------+-------------------------+-----------------------------+-----------------+
        | IPC (preload.js)        | IPC (preload.js)            | IPC (preload.js)
        v                         v                             v
+---------------+       +-------------------+         +--------------------+
| app/index.html|       | app/settings.html |         |   app/glow.html    |
| + stickers.js |       | (Theme, Glow, QR, |         | (Fullscreen edge   |
| (Notch + Dock)|       |  Pinned Apps)     |         |  aura + blackout)  |
+---------------+       +-------------------+         +--------------------+
                                  ^
                                  | WS (LAN :47890) OR Firebase RTDB (Cloud)
                                  v
                    +---------------------------+
                    |    mobile/ (PWA Remote)   |
                    |  hosted at web.app & LAN  |
                    |  app.js + stickers-data.js|
                    +---------------------------+
```

---

## 3. Data Flow (Media & Controls)

### 3.1 Browser Media Path (Extension -> App -> Mobile)
1. `extension/content.js` runs on `<all_urls>` (`all_frames: true`), polling `document.querySelectorAll("video, audio")` + `navigator.mediaSession.metadata` every `1000 ms` (`tick()`).
2. On diff, it sends `{ type: "state", state }` via `chrome.runtime.sendMessage` to `extension/background.js`.
3. `extension/background.js` keeps a `frames` map (`"tabId:frameId"`), enriches `state` with `mediaSource(sender.tab)` (`sourceName`, `sourceIcon` from `/favicon.ico`), runs `pick()` (playing > most recent timestamp), and pushes `{ type: "state", ... }` over `ws://127.0.0.1:47890` to `app/main.js`.
4. `app/main.js` marks `ws.isExtension = true`, stores `lastMediaState = m`, sends `"state"` IPC to `win` and `glowWin`, calls `firebaseSync.pushState(m)` to write `rooms/{room}/state`, and forwards the JSON string to non-sender WS clients (`mobile`).
5. **Control roundtrip:** User clicks play/pause/next/prev/seek on `app/index.html` (via `ipcMain.on("cmd")`) or on `mobile/app.js` (via LAN WS or `rooms/{room}/command`). `broadcastCommand()` checks `isExtensionMedia` (`lastMediaState.source !== "spotify" && lastMediaState.type !== "none"`): if an extension client is connected and active, it sends `{ type: "cmd", cmd, value }` to extension WS clients; otherwise it calls `systemControls.sendMediaKey(...)`.

### 3.2 Native Desktop Media Path (Spotify only)
1. `system-controls.js` `startWatcher()` calls `execFile(MediaIslandCore.exe, ["spotify"])` every `1200 ms`.
2. `MediaIslandCore.cs` `GetSpotifyStatus()` enumerates all visible top-level windows (`EnumWindows`), calls `Process.GetProcessById()` for each window, matches `"spotify"`, and parses `"Artist - Title"` from `GetWindowText()`. If the window title is `"Spotify"`, `"Spotify Free"`, or `"Spotify Premium"`, it assumes paused/idle.
3. No artwork, no album, no timeline (`duration: 0`, `currentTime: 0`), and no non-Spotify native player support exist.

---

## 4. IPC Channel Map (`app/preload.js` -> `app/main.js`)

| Channel | Direction | Pattern | Handler (`main.js`) | Consumer |
| :--- | :--- | :--- | :--- | :--- |
| `state` | Main -> Renderer | `webContents.send` | Extension WS / Spotify watcher | `index.html`, `glow.html` |
| `accent-color` | Main -> Renderer | `webContents.send` | `createWindow`, `applyAccentColor` | `index.html`, `glow.html`, `settings.html` |
| `remote-status` | Main -> Renderer | `webContents.send` | `firebaseSync` status cb | `settings.html` |
| `switch-tab` | Main -> Renderer | `webContents.send` | `openSettings(tab)` | `settings.html` |
| `select-sticker` | Main -> Renderer | `webContents.send` | `createWindow`, `applySticker` | `index.html` |
| `glow-config` | Main -> Renderer | `webContents.send` | `createGlowWindow`, `applyGlowConfig` | `glow.html`, `index.html`, `settings.html` |
| `pinned-apps` | Main -> Renderer | `webContents.send` | `createWindow`, `savePinnedApps` | `index.html` |
| `time-format` | Main -> Renderer | `webContents.send` | `settings:setTimeFormat` | `index.html` |
| `system-controls` | Main -> Renderer | `webContents.send` | `broadcastCommand`, `startWatcher` | `index.html`, `settings.html` |
| `screen-locked` | Main -> Renderer | `webContents.send` | `powerMonitor` lock/unlock | `glow.html` (NOTE: no listener in `glow.html` or `preload.js`!) |
| `cmd` | Renderer -> Main | `ipcRenderer.send` | `ipcMain.on("cmd")` | `index.html`, `glow.html` |
| `drag` | Renderer -> Main | `ipcRenderer.send` | `ipcMain.on("drag")` | `index.html` |
| `interactive` | Renderer -> Main | `ipcRenderer.send` | `ipcMain.on("interactive")` (no-op) | Unused |
| `set-expanded` | Renderer -> Main | `ipcRenderer.send` | `ipcMain.on("set-expanded")` | `index.html` |
| `openSettings` | Renderer -> Main | `ipcRenderer.send` | `ipcMain.on("openSettings")` | `index.html` |
| `island:close` | Renderer -> Main | `ipcRenderer.send` | `ipcMain.on("island:close")` | `index.html` |
| `settings:getAccentColor` / `setAccentColor` | Renderer <-> Main | `ipcMain.handle` | `settings.accentColor` | `index.html`, `settings.html` |
| `settings:getRemoteConfig` / `saveRemoteConfig` / `generateRoomCode` | Renderer <-> Main | `ipcMain.handle` | `settings.roomCode` + QR + Firebase | `settings.html` |
| `settings:getPinnedApps` / `savePinnedApps` / `pickAppFile` / `getDesktopShortcuts` | Renderer <-> Main | `ipcMain.handle` | `settings.pinnedApps` + Desktop scan | `index.html`, `settings.html` |
| `settings:getTimeFormat` / `setTimeFormat` | Renderer <-> Main | `ipcMain.handle` | `settings.timeFormat` | `index.html`, `settings.html` |
| `glow:getConfig` / `setConfig` / `toggle` / `toggleBlackout` | Renderer <-> Main | `ipcMain.handle` | `applyGlowConfig` | `glow.html`, `settings.html` |
| `system:getControls` / `setVolume` / `setBrightness` / `launchApp` | Renderer <-> Main | `ipcMain.handle` | `systemControls` | `index.html`, `settings.html` |

---

## 5. State Management

- **Main process (`app/main.js`)**:
  - In-memory globals: `settings`, `lastMediaState`, `clients` (`Set<WebSocket>`), `isExpanded`, `dragOffset`/`dragWorkArea`/`dragWinWidth`/`dragWinHeight`, `currentRemoteStatus`, `lastMediaCmdTime`, `psbId`.
  - Persisted on disk at `%APPDATA%/media-island/settings.json` (`accentColor`, `roomCode`, `firebaseConfig`, `currentSticker`, `timeFormat`, `glow`, `pinnedApps`, `customPosition`). Notice `firebaseConfig` (including API key) is also written plaintext into `settings.json`.
- **Desktop renderer (`app/index.html` & `app/stickers.js`)**:
  - Local mutable globals (`duration`, `currentTrack`, `dismissedTrack`, `dragging`, `currentTimeFormat`, `isExpanded`, `isPinned`, `currentIndex` in `stickers.js`).
- **Mobile PWA (`mobile/app.js`)**:
  - `localStorage`: `media_island_device_id`, `media_island_room`.
  - Firebase RTDB (`rooms/{roomCode}/`): `desktop`, `state`, `settings`, `controls`, `command`, `activeDevice`.

---

## 6. Dependencies Audit

### NPM Dependencies
- Root (`package.json`): `stick-it-up@^0.3.0`
- App (`app/package.json`):
  - Production: `firebase@^13.1.0`, `qrcode@^1.5.4`, `stick-it-up@^0.3.0` (bundled into the app unnecessarily since static `stickers.js` already exists!), `ws@^8.18.0`.
  - Dev: `electron@^33.0.0` (`33.4.11` installed), `electron-builder@^25.0.0` (`25.1.8` installed).
- Lockfiles: Both root and `app/` have `package-lock.json` (lockfileVersion 3; 504 packages in `app/package-lock.json`).

### External CDN Dependencies (`mobile/index.html`)
- `https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js`
- `https://www.gstatic.com/firebasejs/10.14.1/firebase-database-compat.js`
- `https://cdnjs.cloudflare.com/ajax/libs/html5-qrcode/2.3.8/html5-qrcode.min.js`

### Windows Native / Build Tooling Present on Host
- OS: Windows 10/11 Build `26300` (DisplayVersion `26H2`), Node `v26.13.1`, npm `11.20.0`
- Rust toolchain installed: `rustc 1.100.0` + `cargo 1.100.0`
- `.NET Framework 4.x` `csc.exe` (`C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`) + Windows 10 SDK `Windows.winmd` (`10.0.26100.0`). `.NET 8/9` (`dotnet` CLI) is **not** installed.

---

## 7. Known Bugs, Race Conditions, Dead Code & Inconsistencies

### Functional Bugs & Race Conditions
1. **Extension-dependent media detection:** Without the Chrome extension, zero browsers (Chrome, Edge, Firefox, Brave, Opera, Arc), zero local players (VLC, foobar2000, MPC, WMP), and zero modern media apps (Apple Music, Amazon Music, Tidal, Deezer, games) are detected.
2. **Broken Spotify Desktop UX:** `MediaIslandCore.exe spotify` scrapes only the window title (`"Artist - Title"`). When paused, Spotify resets its window title to `"Spotify Premium"` / `"Spotify Free"`, so `app/main.js` only updates `playing = false` if Spotify was already active, never shows paused track info, and never provides album art, album name, duration, current position, or seek.
3. **Mobile Play/Pause & Local WS Issues:**
   - `mobile/app.js:281` calls `showToast(...)` which **is not defined anywhere** in `mobile/app.js`, causing a `ReferenceError` if a device attempts to send a command while `isRoomBlockedByAnotherDevice` is true.
   - When `mobile/app.js` connects over LAN WebSocket (`isLocalHost && window.location.port`), `main.js:613` sends `ws.send(JSON.stringify(lastMediaState))` which only has `{ type: "music", ... }` (from Spotify) or `{ type: "state", ... }` (from extension). If `lastMediaState` came from Spotify (`type: "music"`), `mobile/app.js:985` checks `if (data.type === "state")` and **silently ignores all Spotify state updates over LAN WebSocket**! Furthermore, `main.js:654` does NOT broadcast Spotify updates to WS clients at all (`onSpotifyState` never iterates `clients`).
   - `mobile/app.js` sends commands via Firebase `rooms/${roomCode}/command` when remote, OR `localWs` when local. However, `isInitialCommandSnapshot` in `firebase-sync.js:59` drops the first command snapshot; if the desktop restarts while a phone already had a command node or connects mid-session, edge behavior is fragile, and commands contain no timestamp expiry or acknowledgment.
4. **Undeclared global in `app/firebase-sync.js:42`:** `lastCommandTimestamp = Date.now();` is assigned without `let`/`const` (leaks to `global`) and never read.
5. **Dual source of truth in `mobile/` vs `app/mobile/`:** `mobile/` is hosted by Firebase (`firebase.json`), while `app/mobile/` is bundled into the Electron app for LAN HTTP serving (`main.js:553`). Changes to one require manual copying to the other unless CI runs (`ci.yml` only copies if `app/mobile` does not exist!).
6. **`screen-locked` IPC dead wire:** `app/main.js:1008-1018` sends `screen-locked` to `glowWin.webContents`, but `preload.js` does not expose `onScreenLocked` and `glow.html` does not listen for it.
7. **Tray menu rebuild overhead:** `app/main.js:389` calls `createTray()`, while `updateTrayMenu()` rebuilds the menu properly; however `applyGlowConfig` unnecessarily invokes `createTray()`.
8. **Fake audio waveform:** The 5-bar waveform in `app/index.html` and `mobile/index.html` is a pure CSS `@keyframes bar` loop, not audio-reactive.
9. **Stickers API mismatch (`app/stickers.js` vs `app/index.html`):** `app/stickers.js:57` mutates `stickerBox.style.transform`, while `app/index.html:210` animates `#sticker-box svg` using `--sticker-offset` and `--sticker-tilt`. Also `stickers.js` reads/executes on load even though `app/stickers.js` holds `5.75 MB` of inline SVG strings.
10. **Hover/leave race & click-through limitation:** `app/main.js:827` `interactive` IPC is a stub calling `win.setIgnoreMouseEvents(false)`. Because the window resizes physically via `win.setBounds` between `266x48` and `656x254` with a `300 ms` timeout in `collapseIsland()`, transparent regions outside the pill corners inside the bounding box still capture mouse events during transitions and while expanded.
11. **`electron` vs `ELECTRON_RUN_AS_NODE` hazard:** No wrapper guard; launching from IDE/agent terminals with `ELECTRON_RUN_AS_NODE=1` silently runs Node and exits without GUI.

### Security Issues (Verified)
1. **Open Firebase Realtime Database (`database.rules.json`):**
   ```json
   "rooms": { "$roomId": { ".read": true, ".write": true } }
   ```
   Any anonymous internet user can enumerate, read, overwrite, or inject commands into any known/guessed `roomId`, including `launchApp`!
2. **Remote Arbitrary Command Execution via `launchApp` (`app/bin/MediaIslandCore.cs:262-269` & `app/main.js:705-715`):**
   - Mobile clients (or anyone writing `launchApp` to `rooms/{roomId}/command` or LAN `ws://*:47890`) can send arbitrary `target` strings to `shell.openPath(trimmed)` / `Process.Start(new ProcessStartInfo(target) { UseShellExecute = true })`. There is **zero whitelist, zero schema validation, and zero device authentication token**.
3. **Hardcoded Firebase Config & Fallback Room Code:**
   - `DEFAULT_FIREBASE_CONFIG` (with `apiKey`, `projectId`, `databaseURL`, `appId`) is hardcoded in both `app/main.js:56-65` and `mobile/app.js:5-14`.
   - `mobile/app.js:801` falls back to hardcoded `roomCode = "island-p6j3fc"` (the author's personal desktop room!).
   - `app/main.js:24-39` silently overwrites/leaves `process.env` and stores `settings.firebaseConfig` in plaintext `settings.json`.
4. **Stored/Reflected XSS Sinks in Renderers & Mobile:**
   - `app/index.html:984` injects `app.name` unescaped into `innerHTML`.
   - `app/settings.html:923,987` injects `app.name` / `app.target` unescaped into `innerHTML`.
   - `mobile/app.js:419-425` builds HTML strings using template literals with `innerHTML`.
   - Media titles/artists use `textContent` (safe), except `app.name`/`target` from `.lnk` filenames or crafted messages could inject HTML/JS.
5. **Unauthenticated LAN HTTP + WebSocket Server (`0.0.0.0:47890`):**
   - `http.createServer` serves `mobile/` with `"Access-Control-Allow-Origin": "*"` and basic `path.normalize` (better than raw join, though lacks explicit `startsWith(mobileDir + path.sep)` root containment check).
   - `WebSocketServer` accepts any LAN or local browser connection with zero origin check, zero room code check, and zero device token. Any website visited by the user could potentially connect to `ws://127.0.0.1:47890` and invoke `launchApp`! (Because browsers do not block `ws://127.0.0.1` unless authenticated!)
6. **Large Binary Blobs in Git (`app/release/`):**
   - Four NSIS installers (`1.0.0`, `1.2.0`, `1.3.0` in standard git objects, `1.3.1` in Git LFS) total ~408 MB in the repository instead of living solely in GitHub Releases.

### Dead Code, Build & Documentation Inconsistencies
- **License Mismatch:** `LICENSE` is **MIT License** (`Copyright (c) 2026 DeepDev02`), whereas `README.md:86` and `app/settings.html:646` state `Copyright © 2026 sayandeep0212. All rights reserved.` and `app/package.json` uses `"copyright": "Copyright © 2026 sayandeep0212"`.
- **Stale Version Strings:** `README.md:11` links to `Media Island Setup 1.0.0.exe`; `app/settings.html:642` prints `Media Island v1.0.0`; `.github/workflows/release.yml:106` falls back to `v1.1.0`; `app/package.json` is `1.3.1`.
- **Unused / Redundant Scripts:** `scripts/embed-stickers-html.js` and `scripts/export-mobile-stickers.js` reference "11 stickers" (legacy), `scripts/build-demo.js` writes to a hardcoded historical brain artifact path, `scripts/patch-installed-asar.js` directly mutates installed `app.asar`.
- **Root `package.json` vs `app/package.json`:** Both install `stick-it-up@^0.3.0`, bloating `app/node_modules` and `app.asar` (~148.5 MB unpacked `app.asar`! Let's optimize `files` in `app/package.json` so dev-only or unused packages aren't packed).
- **`ci.yml` gaps:** Only runs `node -c` on 8 JS files; skips `system-controls.js`, has no linter, no TypeScript typecheck, and no unit/integration tests.

---

## 8. Baseline Runtime & Performance Metrics (Measured 2026-12-05)

Hardware / OS context: Windows 10/11 Build `26300` (`26H2`), 12 logical CPU cores.

| Metric | Packaged App (`Media Island.exe` v1.3.1) | Dev Mode (`electron .`, `app/main.js`) | Target After Upgrade |
| :--- | :--- | :--- | :--- |
| **Processes spawned** | 5 Electron processes | 5 Electron processes | Minimal (Main + 1-2 renderers + 1 lightweight persistent Rust sidecar) |
| **Idle Working Set RAM** | **215.61 MB** (sampled) | **598.26 MB** (609.68 MB at T+3s) | < 150 MB packaged |
| **Idle CPU % (10s avg, 12 cores)** | **4.564%** (`5.484 s` CPU in `10.01 s`) | **5.326%** (`6.391 s` CPU in `10.01 s`) | **< 1.0%** idle |
| **Server-ready Startup Time** | N/A (already running) | **1,085 ms** to HTTP/WS bind | <= 1,000 ms to visible notch |
| **Core Helper Latency (`MediaIslandCore.exe`)** | `status`: **672 ms**, `spotify`: **101 ms** (re-spawned every **1,200 ms**) | Same | **0 process spawns** (persistent stdio JSON pipe, < 2 ms per event) |
| **Eager Sticker Payload** | `app/stickers.js`: **5.75 MB** parsed on startup | `mobile/stickers-data.js`: **5.74 MB** parsed on every phone load | Lazy-loaded catalog / compressed SVGs on demand (< 100 KB initial) |

### Why Idle CPU Is 4.5%–5.3% Today
1. `system-controls.js` calls `execFile("MediaIslandCore.exe", ["spotify"])` every `1,200 ms`, cold-starting the .NET Framework CLR and enumerating all desktop windows + calling `Process.GetProcessById()` ~50 times per minute.
2. `app/index.html` runs `setInterval(updateLiveClock, 1000)` unconditionally, updating DOM text even when collapsed or hidden.
3. `app/stickers.js` parses 5.75 MB of inline SVG strings on launch and swaps heavy DOM SVGs every 30s.

---

## 9. What Breaks Today Without the Chrome Extension

If the Chrome extension is uninstalled or disabled:
- **Zero browser detection** across Chrome, Edge, Firefox, Brave, Opera, and Arc (YouTube, YouTube Music, Spotify Web, SoundCloud, Netflix, Twitch, etc. are all invisible).
- **Zero local player detection** for VLC, foobar2000, MPC-HC/BE, Windows Media Player, Groove/Media Player, iTunes/Apple Music, Amazon Music, Tidal, Deezer, or game audio.
- **Spotify Desktop degradation:** Only `Title` + `Artist` appear while playing (scraped from window title). Album art, album name, playback timeline, duration, seek, and paused-track metadata are all missing.
- **No media controls sync for web players:** `broadcastCommand` falls back to global `VK_MEDIA_PLAY_PAUSE`, which cannot seek or target a specific background player reliably without knowing active sessions.
- **No audio-reactive waveform:** Waveform bars remain purely synthetic CSS keyframes.

---

## 10. Verified Local AI Coding Tool Paths & Schemas (for Phase 4 Module 14)

Verified directly on disk (read-only inspection):
1. **OpenAI Codex CLI (`%USERPROFILE%\.codex\sessions\YYYY\MM\DD\rollout-*.jsonl`)**:
   - Top-level line fields: `timestamp`, `type`, `payload`.
   - Relevant `type` values observed:
     - `session_meta`: `payload.{id, session_id, timestamp, cwd, originator, cli_version, model_provider, context_window, git}`
     - `turn_context`: `payload.{turn_id, cwd, workspace_roots, model, effort}`
     - `event_msg` (`payload.type === "token_count"`): `payload.info.total_token_usage.{input_tokens, cached_input_tokens, cache_write_input_tokens, output_tokens, reasoning_output_tokens, total_tokens}`
     - `event_msg` (`task_started`, `user_message`, `agent_message`, `task_complete`, `patch_apply_end`)
     - `response_item` (`payload.type` in `message`, `function_call`, `custom_tool_call`) -> gives accurate tool call & message counts.
2. **Claude Code (`%USERPROFILE%\.claude\projects\**\*.jsonl` + `%USERPROFILE%\.claude\history.jsonl`)**:
   - Top-level line fields observed: `type` (`user`, `assistant`, `queue-operation`, `attachment`, `file-history-snapshot`), `timestamp`, `sessionId`, `uuid`, `parentUuid`, `cwd`, `version`, `gitBranch`, `message.{role, content, model, usage}`.
   - Missing folders or unrecognized lines will be handled gracefully with zero crashes.
