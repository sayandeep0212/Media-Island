# Contributing to Media Island

Thank you for your interest in contributing to **Media Island**! Whether you are fixing a Windows GSMTC edge case, adding a unit test, improving a notch module, or refining the Mobile PWA remote, we welcome pull requests and issue reports.

## Project Structure

- `native/media-island-core/`: Rust Windows sidecar (GSMTC multi-session media detection, WASAPI loopback FFT, Core Audio device switching, battery/network/performance telemetry, privacy-aware clipboard monitoring).
- `src/main/`: Electron main process, window lifecycle, security/pairing manager, LAN HTTP/WS server (`:47890`), Firebase sync, and local module stores.
- `src/renderer/`: React 19 + TypeScript + Vite desktop notch shell, settings window, edge glow overlay, and lazy-loaded modules.
- `src/mobile/`: React + TypeScript + Vite Mobile PWA remote (synced into `mobile/` and `app/mobile/`).
- `src/shared/`: Shared Zod schemas, module manifests, unit conversions, media ranking logic, and local AI session parsers.
- `tests/`: Vitest unit and sidecar integration smoke tests.
- `extension/`: Optional Chrome extension (off by default; GSMTC works with it uninstalled).

See [ARCHITECTURE.md](./ARCHITECTURE.md) for process topology and security boundaries.

## Local Development Setup

### Prerequisites
- **Windows 10/11** (Windows SDK / GSMTC support for full runtime & Rust sidecar builds)
- **Node.js 20+** and **npm**
- **Rust toolchain** (`cargo` & `rustc`) for compiling `native/media-island-core`

### Install & Build

```bash
# Install root workspace tools (TypeScript, Vite, Vitest, React)
npm install

# Install Electron app runtime dependencies
npm --prefix app install

# Build the native Rust sidecar -> app/bin/media-island-core.exe
npm run build:sidecar

# Build main process TypeScript, desktop renderer, and mobile PWA bundles
npm run build
```

### Run Locally

```bash
npm start
```

> **Note:** `app/scripts/launch-electron.js` automatically unsets `ELECTRON_RUN_AS_NODE` so Electron starts reliably even inside IDE/agent shells. Never commit `.env` or personal `settings.json` files.

## Verification Checklist Before Opening a PR

All pull requests must keep CI green across both Linux validation and Windows build jobs:

```bash
npm run typecheck   # Strict TypeScript check across main, renderer, mobile & tests
npm test            # Vitest suite (including Rust sidecar smoke test on Windows)
npm run build       # Verifies Vite production bundles for desktop & mobile
```

If your changes affect playback, window behavior, or mobile remote sync, also verify against the manual test matrix in [QA_CHECKLIST.md](./QA_CHECKLIST.md).

## Coding & Security Guidelines

- **Original Assets & Branding**: Only use approved icons (`lucide-react`), stickers (`scripts/stickers-catalog.json`), and "Media Island" branding. Do not copy proprietary icons, code, or artwork from third-party notch apps.
- **Strict Validation**: All IPC handlers and remote LAN/Firebase commands must validate inputs using Zod schemas in `src/shared/protocol.ts`. Never execute arbitrary filesystem paths from remote commands.
- **Clipboard & Local Data Privacy**: Preserve `ExcludeClipboardContentFromMonitorProcessing` and `CF_CLIPBOARD_VIEWER_IGNORE` checks in the Rust clipboard watcher and encrypted-at-rest (`safeStorage`) handling in `ClipboardStore`.
- **Idle Performance**: Avoid busy loops, unconditional audio loopback capture (WASAPI FFT must stay disabled unless expanded & playing), or `setIgnoreMouseEvents(..., { forward: true })` hooks that degrade Windows cursor responsiveness.
- **No Tracked Binaries or Secrets**: Never commit compiled `.exe` binaries (`app/bin/*.exe`, `app/release/`) or `.env` files.

## Pull Request Process

1. Fork or branch from `main` using a descriptive branch name (`fix/...`, `feat/...`, `docs/...`).
2. Keep commits focused and well-scoped, with tests added in `tests/` for new logic or bug fixes.
3. Update relevant documentation (`README.md`, `ARCHITECTURE.md`, or `CHANGELOG.md`) if behavior changes.
4. Ensure GitHub Actions workflows in `.github/workflows/ci.yml` pass cleanly before requesting review.
