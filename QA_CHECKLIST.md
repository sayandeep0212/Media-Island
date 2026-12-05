# QA Checklist — Media Island v2.0.0

Verify manually on your Windows desktop with the Chrome Extension **completely uninstalled**:

## Multi-Source Media Matrix (GSMTC & WASAPI)
- [ ] **Google Chrome** (YouTube & YouTube Music): title, channel, 256×256 thumbnail, seek bar, play/pause, next/prev work; closing tab hands off cleanly to next session.
- [ ] **Microsoft Edge / Brave / Firefox**: metadata, artwork, and play/pause/skip controls respond within 200 ms.
- [ ] **Spotify Desktop**: play/pause, next/prev, artwork, ad badge on Spotify Free ads, shuffle/repeat toggles.
- [ ] **VLC Media Player / MPC-HC / Windows Media Player**: title, progress scrubbing, play/pause.
- [ ] **Live Streams** (Twitch / YouTube Live): displays `LIVE`, disables invalid seek bar, no duration drift.
- [ ] **Multi-Source Switching**: play two sources (e.g., Chrome paused + Spotify playing), confirm auto-selection picks Spotify, then click Chrome chip in Media tab to override manually.
- [ ] **Priority & Ignore Lists**: add a browser/app to `Ignored Apps` in Settings -> Media Sources and confirm it disappears immediately.
- [ ] **Audio-Reactive Spectrum**: expand Media tab while audio plays -> confirm 48-band WASAPI FFT dances smoothly; pause/collapse -> confirm loopback stops (`fftActive: false`).

## Shell & UX
- [ ] **Rounded Dark Glass**: zero rectangular black box shadow outside curved pill perimeter.
- [ ] **Smooth Cursor**: moving cursor into/out of collapsed and expanded notch causes zero cursor stutter or lag.
- [ ] **Drag & Snap**: drag notch header to another screen position -> stays put across restarts; click Snap-to-Top-Center -> returns cleanly.
- [ ] **Close (`X`)**: clicking Close hides notch completely; tray icon or `Ctrl+Shift+Space` restores it.
- [ ] **Idle Animation & Fullscreen Auto-Hide**: animated blinking eyes/wave/clock visible when collapsed; opening fullscreen YouTube/game hides notch automatically and restores on exit.
- [ ] **Dock & Keyboard**: test `Alt+1..9` hotkeys, `+` customize dock visibility/reorder.

## Mobile PWA (`https://media-island.web.app` & LAN)
- [ ] Scan QR on phone -> pairs into room and switches to Media view.
- [ ] Play/Pause, Next/Prev, Seek, Accent color, Sticker sync match desktop both on LAN Wi-Fi and Cloud relay.
- [ ] Single active phone lock prevents a second unauthorized phone until room rotated or device revoked.
- [ ] Drop tab sends file from phone -> appears in `Downloads\Media Island Drops`.
