import fs from "fs";
import path from "path";
import { app, BrowserWindow, clipboard, desktopCapturer, ipcMain, screen, shell } from "electron";

export interface CaptureItem {
  id: string;
  kind: "screenshot" | "recording";
  filePath: string;
  fileName: string;
  width: number;
  height: number;
  previewDataUrl?: string;
  createdAt: number;
}

export interface AreaSelection {
  x: number;
  y: number;
  width: number;
  height: number;
  displayId: number;
  displayBounds: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
}

function timestampName(prefix: string, ext: string): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${prefix} ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}-${pad(d.getMinutes())}-${pad(d.getSeconds())}.${ext}`;
}

export function getScreenshotsDir(): string {
  const dir = path.join(app.getPath("pictures"), "Screenshots");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getRecordingsDir(): string {
  const dir = path.join(app.getPath("videos"), "Recordings");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function pickAreaOverlay(): Promise<AreaSelection | null> {
  return new Promise((resolve) => {
    const cursor = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(cursor);
    const { x, y, width, height } = display.bounds;
    const channel = `capture:area-done-${Date.now()}`;
    let settled = false;

    const finish = (val: AreaSelection | null) => {
      if (settled) return;
      settled = true;
      ipcMain.removeAllListeners(channel);
      if (!overlay.isDestroyed()) overlay.destroy();
      resolve(val);
    };

    const overlay = new BrowserWindow({
      x,
      y,
      width,
      height,
      transparent: true,
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      fullscreenable: false,
      hasShadow: false,
      webPreferences: {
        nodeIntegration: true,
        contextIsolation: false,
      },
    });
    overlay.setAlwaysOnTop(true, "screen-saver");

    ipcMain.once(channel, (_ev, rect: { x: number; y: number; width: number; height: number } | null) => {
      if (!rect || rect.width < 12 || rect.height < 12) {
        finish(null);
      } else {
        finish({
          ...rect,
          displayId: display.id,
          displayBounds: { x, y, width, height },
          scaleFactor: display.scaleFactor || 1,
        });
      }
    });

    overlay.on("closed", () => finish(null));

    const html = `<!DOCTYPE html>
<html>
<head>
<style>
  * { box-sizing: border-box; user-select: none; }
  html, body {
    margin: 0; width: 100%; height: 100%; overflow: hidden;
    background: rgba(8, 10, 16, 0.36); cursor: crosshair;
    font-family: system-ui, -apple-system, sans-serif;
  }
  #hint {
    position: fixed; top: 22px; left: 50%; transform: translateX(-50%);
    background: rgba(12, 16, 24, 0.9); color: #f8fafc;
    border: 1px solid rgba(255,255,255,0.2); border-radius: 999px;
    padding: 8px 16px; font-size: 13px; pointer-events: none;
  }
  #box {
    position: fixed; display: none;
    border: 2px solid #22d3ee; background: rgba(34, 211, 238, 0.08);
    box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.35);
  }
  #dims {
    position: fixed; display: none;
    background: #0f172a; color: #f8fafc; font-size: 11px;
    padding: 3px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.18);
    pointer-events: none;
  }
</style>
</head>
<body>
  <div id="hint">Drag to select area · Press Esc to cancel</div>
  <div id="box"></div>
  <div id="dims"></div>
  <script>
    const { ipcRenderer } = require("electron");
    const box = document.getElementById("box");
    const dims = document.getElementById("dims");
    let sx = 0, sy = 0, active = false;
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") ipcRenderer.send("${channel}", null);
    });
    window.addEventListener("mousedown", (e) => {
      active = true; sx = e.clientX; sy = e.clientY;
      box.style.display = "block"; dims.style.display = "block";
    });
    window.addEventListener("mousemove", (e) => {
      if (!active) return;
      const rx = Math.min(sx, e.clientX);
      const ry = Math.min(sy, e.clientY);
      const rw = Math.abs(e.clientX - sx);
      const rh = Math.abs(e.clientY - sy);
      box.style.left = rx + "px"; box.style.top = ry + "px";
      box.style.width = rw + "px"; box.style.height = rh + "px";
      dims.textContent = rw + " × " + rh;
      dims.style.left = rx + "px"; dims.style.top = Math.max(6, ry - 26) + "px";
    });
    window.addEventListener("mouseup", (e) => {
      if (!active) return;
      active = false;
      const rx = Math.min(sx, e.clientX);
      const ry = Math.min(sy, e.clientY);
      const rw = Math.abs(e.clientX - sx);
      const rh = Math.abs(e.clientY - sy);
      ipcRenderer.send("${channel}", { x: rx, y: ry, width: rw, height: rh });
    });
  </script>
</body>
</html>`;

    overlay.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  });
}

export class CaptureService {
  private recent: CaptureItem[] = [];
  private notchWinProvider: () => BrowserWindow | null;

  constructor(notchWinProvider: () => BrowserWindow | null) {
    this.notchWinProvider = notchWinProvider;
  }

  getRecent(): CaptureItem[] {
    return this.recent.filter((c) => fs.existsSync(c.filePath));
  }

  async takeScreenshot(mode: "fullscreen" | "area"): Promise<CaptureItem | null> {
    const notch = this.notchWinProvider();
    let area: AreaSelection | null = null;

    if (mode === "area") {
      if (notch && !notch.isDestroyed()) notch.setOpacity(0);
      try {
        area = await pickAreaOverlay();
      } finally {
        if (notch && !notch.isDestroyed()) notch.setOpacity(1);
      }
      if (!area) return null;
    } else if (notch && !notch.isDestroyed()) {
      notch.setOpacity(0);
      await new Promise((r) => setTimeout(r, 90));
    }

    try {
      const display = area
        ? screen.getAllDisplays().find((d) => d.id === area!.displayId) || screen.getPrimaryDisplay()
        : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      const scale = display.scaleFactor || 1;
      const physW = Math.round(display.bounds.width * scale);
      const physH = Math.round(display.bounds.height * scale);

      const sources = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: { width: physW, height: physH },
      });
      const picked = sources.find((s) => s.display_id === String(display.id)) || sources[0];
      if (!picked || picked.thumbnail.isEmpty()) return null;

      let img = picked.thumbnail;
      if (area) {
        const imgSize = img.getSize();
        const sx = imgSize.width / display.bounds.width;
        const sy = imgSize.height / display.bounds.height;
        img = img.crop({
          x: Math.max(0, Math.round(area.x * sx)),
          y: Math.max(0, Math.round(area.y * sy)),
          width: Math.max(10, Math.round(area.width * sx)),
          height: Math.max(10, Math.round(area.height * sy)),
        });
      }

      const dir = getScreenshotsDir();
      const fileName = timestampName("Screenshot", "png");
      const filePath = path.join(dir, fileName);
      const pngBuf = img.toPNG();
      fs.writeFileSync(filePath, pngBuf);
      clipboard.writeImage(img);

      const size = img.getSize();
      const previewBuf = img.resize({ width: Math.min(480, size.width) }).toJPEG(80);
      const item: CaptureItem = {
        id: `cap_${Date.now()}`,
        kind: "screenshot",
        filePath,
        fileName,
        width: size.width,
        height: size.height,
        previewDataUrl: `data:image/jpeg;base64,${previewBuf.toString("base64")}`,
        createdAt: Date.now(),
      };
      this.recent = [item, ...this.recent].slice(0, 12);
      return item;
    } finally {
      if (notch && !notch.isDestroyed()) notch.setOpacity(1);
    }
  }

  saveRecording(bytes: Uint8Array, width: number, height: number): CaptureItem {
    const dir = getRecordingsDir();
    const fileName = timestampName("Recording", "webm");
    const filePath = path.join(dir, fileName);
    fs.writeFileSync(filePath, Buffer.from(bytes));
    const item: CaptureItem = {
      id: `rec_${Date.now()}`,
      kind: "recording",
      filePath,
      fileName,
      width,
      height,
      createdAt: Date.now(),
    };
    this.recent = [item, ...this.recent].slice(0, 12);
    return item;
  }

  openFolder(kind: "screenshots" | "recordings"): void {
    const dir = kind === "recordings" ? getRecordingsDir() : getScreenshotsDir();
    void shell.openPath(dir);
  }
}
