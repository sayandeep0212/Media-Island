import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import { WebSocketServer, WebSocket } from "ws";
import { RemoteCommandSchema, type RemoteCommand } from "../shared/protocol";
import type { AppLogger } from "./logger";
import type { MediaCoordinator } from "./media/coordinator";
import type { DropStore } from "./modules/drop-store";
import { encryptStateEnvelope, type SecurityManager } from "./security";
import type { SettingsStore } from "./settings";

const WS_PORT = 47890;

export function getLanAddress(): string {
  const ifaces = os.networkInterfaces();
  const candidates: Array<{ name: string; address: string; priority: number }> = [];
  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    const lower = name.toLowerCase();
    const isVirtual =
      lower.includes("virtual") ||
      lower.includes("vbox") ||
      lower.includes("vmware") ||
      lower.includes("vethernet") ||
      lower.includes("wsl") ||
      lower.includes("loopback");
    const isWifi = lower.includes("wi-fi") || lower.includes("wifi") || lower.includes("wlan");

    for (const entry of entries) {
      if (entry.family === "IPv4" && !entry.internal) {
        if (entry.address.startsWith("192.168.56.")) continue;
        const priority = isVirtual ? 0 : isWifi ? 3 : 2;
        candidates.push({ name, address: entry.address, priority });
      }
    }
  }
  candidates.sort((a, b) => b.priority - a.priority);
  return candidates[0]?.address || "127.0.0.1";
}

export interface LanServerDeps {
  mobileDir: string;
  stickersCatalogPath: string;
  settingsStore: SettingsStore;
  security: SecurityManager;
  mediaCoordinator: MediaCoordinator;
  dropStore: DropStore;
  logger: AppLogger;
  onRemoteCommand: (cmd: RemoteCommand) => void;
  getFullSyncState: () => Record<string, unknown>;
  getLatestScreenshot?: () => { buffer: Buffer; mimeType: string; fileName: string } | null;
}

export class LanServer {
  private httpServer: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private wsClients = new Set<WebSocket>();
  private authenticatedClients = new Map<WebSocket, { deviceId: string; room: string }>();
  private extensionClients = new Set<WebSocket>();
  private lastBroadcastJson = "";

  constructor(private readonly deps: LanServerDeps) {}

  getPort(): number {
    return WS_PORT;
  }

  getLanUrl(): string {
    return `http://${getLanAddress()}:${WS_PORT}`;
  }

  private getAllowedOrigins(): Set<string> {
    return new Set([
      "https://media-island.web.app",
      "https://media-island.firebaseapp.com",
      `http://localhost:${WS_PORT}`,
      `http://127.0.0.1:${WS_PORT}`,
      this.getLanUrl(),
    ]);
  }

  private sendEncryptedState(ws: WebSocket): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    const envelope = encryptStateEnvelope(
      this.deps.security.getPairingSecret(),
      this.deps.getFullSyncState()
    );
    ws.send(JSON.stringify({ type: "state", ...envelope }));
  }

  start(): void {
    if (this.httpServer) return;

    this.httpServer = http.createServer((req, res) => {
      this.handleHttp(req, res).catch((err) => {
        this.deps.logger.error("http", "Request failed", {
          error: err instanceof Error ? err.message : String(err),
        });
        if (!res.headersSent) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Internal server error" }));
        }
      });
    });

    this.wss = new WebSocketServer({ server: this.httpServer });
    this.wss.on("connection", (ws, req) => {
      const origin = String(req.headers.origin || "").trim();
      const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      const isExt = url.searchParams.get("client") === "extension";

      if (isExt) {
        if (origin && !origin.startsWith("chrome-extension://")) {
          ws.close();
          return;
        }
        this.extensionClients.add(ws);
        ws.on("message", (raw) => this.handleExtensionMessage(raw.toString()));
        ws.on("close", () => this.extensionClients.delete(ws));
        return;
      }

      if (origin && !this.getAllowedOrigins().has(origin)) {
        ws.close();
        return;
      }

      this.wsClients.add(ws);
      // Do NOT send sensitive state until client proves pairing key & room ownership

      ws.on("message", (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
          if (msg.type === "ext_media") {
            this.deps.mediaCoordinator.ingestExtensionState(msg as any);
            return;
          }

          if (msg.type === "pair" && typeof msg.deviceId === "string" && typeof msg.room === "string") {
            const ts = typeof msg.ts === "number" ? msg.ts : undefined;
            const sig = typeof msg.sig === "string" ? msg.sig : undefined;
            const pairRes = this.deps.security.verifySignedPair(
              msg.deviceId,
              String(msg.label || "Phone"),
              msg.room,
              ts,
              sig
            );
            ws.send(JSON.stringify({ type: "pair_result", ...pairRes }));
            if (pairRes.ok) {
              this.authenticatedClients.set(ws, { deviceId: msg.deviceId, room: msg.room });
              this.sendEncryptedState(ws);
            }
            return;
          }

          if (msg.type === "auth" && typeof msg.deviceId === "string" && typeof msg.room === "string") {
            const ts = typeof msg.ts === "number" ? msg.ts : 0;
            const sig = typeof msg.sig === "string" ? msg.sig : "";
            const pairVerify = this.deps.security.verifySignedPair(
              msg.deviceId,
              String(msg.label || "Phone"),
              msg.room,
              ts,
              sig
            );
            if (!pairVerify.ok) {
              ws.send(JSON.stringify({ type: "error", error: pairVerify.error }));
              return;
            }
            this.authenticatedClients.set(ws, { deviceId: msg.deviceId, room: msg.room });
            ws.send(JSON.stringify({ type: "pair_result", ...pairVerify }));
            this.sendEncryptedState(ws);
            return;
          }

          const parsed = RemoteCommandSchema.safeParse(msg);
          if (!parsed.success) {
            ws.send(JSON.stringify({ type: "error", error: "Invalid command schema" }));
            return;
          }
          const cmd = parsed.data;
          const room = typeof msg.room === "string" ? msg.room.trim() : "";
          const auth = this.deps.security.verifySignedCommand(cmd, room);
          if (!auth.ok) {
            ws.send(JSON.stringify({ type: "error", error: auth.reason || "unauthorized" }));
            return;
          }
          if (!this.deps.security.checkRateLimit(cmd.deviceId || "lan")) {
            ws.send(JSON.stringify({ type: "error", error: "rate_limited" }));
            return;
          }
          if (!this.authenticatedClients.has(ws) && cmd.deviceId) {
            this.authenticatedClients.set(ws, { deviceId: cmd.deviceId, room });
            this.sendEncryptedState(ws);
          }
          this.deps.onRemoteCommand(cmd);
        } catch {
          // ignore malformed WS frames
        }
      });

      ws.on("close", () => {
        this.wsClients.delete(ws);
        this.authenticatedClients.delete(ws);
      });
    });

    this.httpServer.on("error", (err) => {
      this.deps.logger.warn("http", "LAN server listen error", { error: err.message });
    });

    this.httpServer.listen(WS_PORT, "0.0.0.0", () => {
      this.deps.logger.info("http", `LAN server listening at ${this.getLanUrl()}`);
    });
  }

  stop(): void {
    for (const c of this.wsClients) {
      try {
        c.close();
      } catch {
        // ignore
      }
    }
    this.wsClients.clear();
    this.authenticatedClients.clear();
    this.extensionClients.clear();
    if (this.wss) {
      this.wss.close();
      this.wss = null;
    }
    if (this.httpServer) {
      this.httpServer.close();
      this.httpServer = null;
    }
  }

  broadcastState(state: Record<string, unknown>): void {
    if (this.authenticatedClients.size === 0) return;
    const serialized = JSON.stringify(state);
    if (serialized === this.lastBroadcastJson) return;
    this.lastBroadcastJson = serialized;

    const envelope = encryptStateEnvelope(this.deps.security.getPairingSecret(), state);
    const payload = JSON.stringify({ type: "state", ...envelope });
    for (const ws of this.authenticatedClients.keys()) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    }
  }

  broadcastFft(bands: number[]): void {
    if (this.authenticatedClients.size === 0) return;
    const payload = JSON.stringify({ type: "fft", bands });
    for (const ws of this.authenticatedClients.keys()) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    }
  }

  sendExtensionCommand(cmd: { cmd: string; value?: unknown }): void {
    const payload = JSON.stringify({ action: cmd.cmd, value: cmd.value });
    for (const ws of this.extensionClients) {
      if (ws.readyState === WebSocket.OPEN) ws.send(payload);
    }
  }

  private handleExtensionMessage(raw: string): void {
    try {
      const msg = JSON.parse(raw) as Record<string, unknown>;
      this.deps.mediaCoordinator.ingestExtensionState(msg as any);
    } catch {
      // ignore
    }
  }

  private async handleHttp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const origin = String(req.headers.origin || "").trim();
    if (origin && this.getAllowedOrigins().has(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    }
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, X-Room-Code, X-Device-Id, X-Device-Token, X-File-Name, X-Request-Ts, X-Request-Sig"
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");

    if (req.method === "OPTIONS") {
      res.writeHead(origin && !this.getAllowedOrigins().has(origin) ? 403 : 204);
      res.end();
      return;
    }

    const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const pathname = decodeURIComponent(reqUrl.pathname);

    if (pathname === "/api/health" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ ok: true, e2e: true, lanUrl: this.getLanUrl() }));
      return;
    }

    if (pathname === "/api/pair" && req.method === "POST") {
      const body = await readBodyJson(req, 16_384);
      const out = this.deps.security.verifySignedPair(
        String(body.deviceId || ""),
        String(body.label || "Phone"),
        String(body.room || ""),
        typeof body.ts === "number" ? body.ts : undefined,
        typeof body.sig === "string" ? body.sig : undefined
      );
      res.writeHead(out.ok ? 200 : 403, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(out));
      return;
    }

    // Drop download PC -> Phone
    if (pathname.startsWith("/api/drop/download/") && req.method === "GET") {
      const itemId = pathname.slice("/api/drop/download/".length);
      const room = reqUrl.searchParams.get("room") || String(req.headers["x-room-code"] || "");
      const deviceId = reqUrl.searchParams.get("deviceId") || String(req.headers["x-device-id"] || "");
      const token = reqUrl.searchParams.get("token") || String(req.headers["x-device-token"] || "");
      const ts = Number(reqUrl.searchParams.get("ts") || req.headers["x-request-ts"] || 0);
      const sig = reqUrl.searchParams.get("sig") || String(req.headers["x-request-sig"] || "");
      const auth = this.deps.security.verifySignedHttpRequest("GET", pathname, room, deviceId, token, ts, sig);
      if (!auth.ok) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: auth.reason }));
        return;
      }
      const item = this.deps.dropStore.getItem(itemId);
      if (!item || !fs.existsSync(item.localPath)) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Not found" }));
        return;
      }
      res.writeHead(200, {
        "Content-Type": item.mimeType,
        "Content-Length": item.sizeBytes,
        "Content-Disposition": `attachment; filename="${encodeURIComponent(item.fileName)}"`,
        "Cache-Control": "no-store",
      });
      fs.createReadStream(item.localPath).pipe(res);
      this.deps.dropStore.markDownloaded(item.id);
      return;
    }

    // Drop upload Phone -> PC (raw binary body with X-File-Name)
    if (pathname === "/api/drop/upload" && req.method === "POST") {
      const room = String(req.headers["x-room-code"] || reqUrl.searchParams.get("room") || "");
      const deviceId = String(req.headers["x-device-id"] || reqUrl.searchParams.get("deviceId") || "");
      const token = String(req.headers["x-device-token"] || reqUrl.searchParams.get("token") || "");
      const ts = Number(req.headers["x-request-ts"] || reqUrl.searchParams.get("ts") || 0);
      const sig = String(req.headers["x-request-sig"] || reqUrl.searchParams.get("sig") || "");
      const auth = this.deps.security.verifySignedHttpRequest("POST", pathname, room, deviceId, token, ts, sig);
      if (!auth.ok) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: auth.reason }));
        return;
      }
      const fileName = decodeURIComponent(String(req.headers["x-file-name"] || "phone-file.bin"));
      const buf = await readBodyBuffer(req, 50 * 1024 * 1024);
      const item = this.deps.dropStore.saveUploadFromPhone(fileName, buf);
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ ok: true, item }));
      return;
    }

    if (pathname === "/api/screenshot/latest" && req.method === "GET") {
      const room = reqUrl.searchParams.get("room") || String(req.headers["x-room-code"] || "");
      const deviceId = reqUrl.searchParams.get("deviceId") || String(req.headers["x-device-id"] || "");
      const token = reqUrl.searchParams.get("token") || String(req.headers["x-device-token"] || "");
      const ts = Number(reqUrl.searchParams.get("ts") || req.headers["x-request-ts"] || 0);
      const sig = reqUrl.searchParams.get("sig") || String(req.headers["x-request-sig"] || "");
      const auth = this.deps.security.verifySignedHttpRequest("GET", pathname, room, deviceId, token, ts, sig);
      if (!auth.ok) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: auth.reason }));
        return;
      }
      const shot = this.deps.getLatestScreenshot?.();
      if (!shot) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "No in-memory screenshot captured yet" }));
        return;
      }
      res.writeHead(200, {
        "Content-Type": shot.mimeType,
        "Content-Length": shot.buffer.length,
        "Content-Disposition": `attachment; filename="${shot.fileName}"`,
        "Cache-Control": "no-store",
      });
      res.end(shot.buffer);
      return;
    }

    if (pathname === "/stickers-catalog.json" && fs.existsSync(this.deps.stickersCatalogPath)) {
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" });
      fs.createReadStream(this.deps.stickersCatalogPath).pipe(res);
      return;
    }

    // Serve static Mobile PWA from app/mobile
    const cleanRel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const resolved = path.normalize(path.join(this.deps.mobileDir, cleanRel));
    if (!resolved.startsWith(path.normalize(this.deps.mobileDir))) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    let fileToServe = resolved;
    if (!fs.existsSync(fileToServe) || fs.statSync(fileToServe).isDirectory()) {
      fileToServe = path.join(this.deps.mobileDir, "index.html");
    }

    if (!fs.existsSync(fileToServe)) {
      res.writeHead(404);
      res.end("Mobile bundle not found");
      return;
    }

    res.writeHead(200, { "Content-Type": mimeForPath(fileToServe) });
    fs.createReadStream(fileToServe).pipe(res);
  }
}

function readBodyBuffer(req: http.IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        reject(new Error(`Payload exceeds ${maxBytes} bytes`));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readBodyJson(req: http.IncomingMessage, maxBytes: number): Promise<Record<string, unknown>> {
  const buf = await readBodyBuffer(req, maxBytes);
  try {
    return JSON.parse(buf.toString("utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function mimeForPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
  };
  return map[ext] || "application/octet-stream";
}
