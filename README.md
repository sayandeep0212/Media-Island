# Media Island (v2.1.0)

**Extension-free Windows Dynamic Island, System Hub & Mobile PWA Remote.**

Media Island transforms the top notch area of your Windows PC into a hardware-accelerated productivity island powered by a native Rust sidecar (`media-island-core.exe`) using **Windows GSMTC** (`GlobalSystemMediaTransportControls`) and **WASAPI Loopback FFT**, paired with a synced mobile PWA remote ([media-island.web.app](https://media-island.web.app)).

[![Download Windows Installer](https://img.shields.io/badge/Download-Windows%20Installer%20(.exe)-0ea5e9?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/sayandeep0212/Media-Island/releases/latest/download/Media.Island.Setup.2.1.0.exe)
[![Open Mobile Web App](https://img.shields.io/badge/Web%20App-media--island.web.app-10b981?style=for-the-badge&logo=googlechrome&logoColor=white)](https://media-island.web.app)
[![View Releases](https://img.shields.io/badge/GitHub%20Releases-v2.1.0-1f2937?style=for-the-badge&logo=github&logoColor=white)](https://github.com/sayandeep0212/Media-Island/releases/tag/v2.1.0)

## What's New in v2.1.0
- **Docs & PDF Converter (`Alt+Shift+D`)**: Offline **Word → PDF**, **PDF → Word (.docx)**, and **Edit PDF** (reorder, rotate, delete pages, merge, split, text watermark) with drag-out recent history.
- **Screenshot & Screen Recording (`Alt+Shift+S`)**: Full-screen & drag-select **Area** screenshots (auto-saved to `Pictures\Screenshots` & copied to clipboard) + Full-screen/Area **Screen Recording** with **System sound** & **Microphone** toggles.
- **Teleprompter (`Alt+Shift+P`)**: Floating script prompter with WPM speed control, auto-scroll, scrub bar, and **Hide in shares** (`setContentProtection`).
- **Live Video Preview in Notch**: Watch your active playing video window live inside the **Media** module (`Watch Video` toggle).
- **Bluetooth Devices & Charge**: Live connected Bluetooth device names, category icons, persisted connection records, and battery percentages in the Notch header, Home, and System tab.
- **Animated Day / Night / Rain / Wind Weather**: Live glowing Day Sun, Night Moon + stars, falling Rain, and blowing Wind animations synced to Open-Meteo `is_day` and wind speed.
- **Mobile Chat & Drop Download Fixes**: Fixed mobile text chat HMAC verification and HTTPS→LAN Drop file download fallback.

## Highlights from v2.0.0
- **100% Extension-Free Media & Spectrum**: Automatically detects and controls every Windows media source (Chrome, Edge, Firefox, Brave, Opera, Arc, Spotify desktop, VLC, foobar2000, MPC, Apple Music, Tidal, Windows Media Player) via native Windows GSMTC + WASAPI 48-band audio FFT — no Chrome extension required.
- **Multi-Source Chip Switcher & Smart Ranking**: Switch active audio sources inline, configure Priority & Ignore app lists in Settings, detect ads, handle live streams, and interpolate timelines smoothly.
- **15 Lazy-Loaded Notch Modules**:
  1. **Home** — Dashboard with CPU/RAM/Disk gauges, Screen Time, Weather, Focus quick-start, Clipboard preview, Quick Notes
  2. **Media** — Artwork, spinning vinyl, multi-source chips, seek/shuffle/repeat, 48-band WASAPI FFT spectrum
  3. **System** — Power/battery telemetry, Wi-Fi SSID & live down/up sparklines, CPU/RAM/Disk sparklines, Master volume + default audio output device switcher
  4. **Timers** — Pomodoro 4-cycle focus timer, Countdown presets, Stopwatch, Water intake tracker (`0/8`), native notifications
  5. **Clipboard** — DPAPI-encrypted local clipboard history (text, links, files, images <= 5 MB) ignoring password managers
  6. **Notes** — Searchable autosaving markdown notes with Home quick-capture
  7. **Weather** — Open-Meteo current conditions, °C/°F toggle, 6h strip, 5-day range forecast, UV/wind/humidity + offline cache
  8. **Clock** — Notch-style Digital/Analog clock, 12/24h, seconds/date styles, multi-timezone World Clocks
  9. **Units** — Length, Mass, Temperature, Data, Volume, Speed, Time, and cached Currency converter
  10. **Links** — Multi-engine web search, saved bookmarks, and clipboard URL suggestions
  11. **File Shelf** — Multi-shelf temporary workspace with drag-in, file copy/reference modes, and native drag-out to any app
  12. **Quick Actions** — Pinned app launcher, Neon Edge Glow, Sleep Blackout, Lock/Sleep PC
  13. **Screen Time** — Idle-gated foreground app analytics, 7-day chart, editable daily limit, pause & exclude controls
  14. **Drop** — Direct LAN PC↔Phone chunked file transfer (up to 50 MB)
  15. **AI Coding** — Local read-only parser for OpenAI Codex CLI (`~/.codex/sessions`) & Claude Code (`~/.claude/projects`) token/cost telemetry
- **Smooth Click-Through & Rounded Glass Shell**: Zero dark rectangular background box, configurable idle styles (Eyes, Wave, Clock, Minimal), snap-to-top-center, multi-monitor & fullscreen auto-hide, global shortcuts (`Alt+1..9` & `Ctrl+Shift+Space`).
- **Upgraded Mobile PWA (`media-island.web.app`)**: Media + Source switcher + FFT spectrum, System controls + Audio Device switcher, Focus Timer / Clipboard Push / Notes, LAN File Drop, QR Scanner, and single-active-device lock.

## Architecture & Development

See [ARCHITECTURE.md](./ARCHITECTURE.md) for process design, sidecar NDJSON protocol, and module structure.

### Prerequisites
- Node.js 20+
- Rust (`cargo` / `rustc`) on Windows (to compile `native/media-island-core`)

### Setup & Commands
```bash
npm install
npm --prefix app install
npm run build:sidecar   # Compiles Rust native binary -> app/bin/media-island-core.exe
npm run typecheck       # Strict TypeScript check across main, renderer, mobile & tests
npm test                # Vitest unit & sidecar smoke suite
npm run build           # Compiles main TS, React renderer & Mobile PWA bundles
npm start               # Launches Electron desktop app cleanly
npm run build:win       # Produces signed/unpacked NSIS installer in app/release/
```

## Optional Chrome Extension
An optional Chrome extension remains in `/extension` only for edge cases where a browser site suppresses Windows GSMTC (for example inside certain incognito configurations). Toggle **Optional Chrome Extension Enhanced Mode** in Settings -> Media Sources if needed; everything works out of the box with it uninstalled.

## Support & Sponsorship
If Media Island helps your daily workflow, you can support ongoing development:

[![Sponsor on GitHub](https://img.shields.io/badge/Sponsor-GitHub%20Sponsors-ea4aaa?logo=githubsponsors&logoColor=white&style=for-the-badge)](https://github.com/sponsors/sayandeep0212)
[![Buy Me a Coffee](https://img.shields.io/badge/Support-Buy%20Me%20a%20Coffee-ffdd00?logo=buymeacoffee&logoColor=000000&style=for-the-badge)](https://buymeacoffee.com/sayandeep0e)

- GitHub Sponsors: https://github.com/sponsors/sayandeep0212
- Buy Me a Coffee: https://buymeacoffee.com/sayandeep0e

## License
MIT © [sayandeep0212](https://github.com/sayandeep0212)
