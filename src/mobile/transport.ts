export interface PairingConfig {
  room: string;
  lanUrl: string;
  pairingKey: string;
  deviceId: string;
  token: string;
  dbUrl: string;
}

const DEFAULT_DB_URL = "https://media-island-default-rtdb.firebaseio.com";

export function extractPairingKeyFromUrl(url: URL): string {
  const hash = (url.hash || "").replace(/^#/, "");
  const hashParams = new URLSearchParams(hash);
  return (hashParams.get("k") || url.searchParams.get("k") || "").trim();
}

export function loadPairingConfig(): PairingConfig {
  const curUrl = new URL(window.location.href);
  const urlRoom = curUrl.searchParams.get("room") || "";
  const urlLan = curUrl.searchParams.get("lan") || "";
  const urlKey = extractPairingKeyFromUrl(curUrl);

  let deviceId = localStorage.getItem("mi_device_id");
  if (!deviceId) {
    deviceId = `phone_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem("mi_device_id", deviceId);
  }

  const savedRoom = localStorage.getItem("mi_room") || "";
  const savedLan = localStorage.getItem("mi_lan") || "";
  const savedKey = localStorage.getItem("mi_key") || "";
  const savedToken = localStorage.getItem("mi_token") || "";

  const room = (urlRoom || savedRoom).trim();
  const lanUrl = (
    urlLan ||
    (window.location.port === "47890" ? window.location.origin : savedLan)
  ).replace(/\/+$/, "");
  const pairingKey = (urlKey || savedKey).trim();

  if (urlRoom) localStorage.setItem("mi_room", room);
  if (urlLan) localStorage.setItem("mi_lan", lanUrl);
  if (urlKey) {
    localStorage.setItem("mi_key", pairingKey);
    // Strip secret fragment from URL bar / browser history immediately
    curUrl.hash = "";
    curUrl.searchParams.delete("k");
    window.history.replaceState({}, "", curUrl.toString());
  }

  return {
    room,
    lanUrl,
    pairingKey,
    deviceId,
    token: savedToken,
    dbUrl: DEFAULT_DB_URL,
  };
}

function stableSerialize(value: unknown): string {
  if (value === undefined || value === null) return "null";
  if (typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableSerialize(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableSerialize(obj[k])}`).join(",")}}`;
}

function bytesToHex(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return window.crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

async function signHmac(secret: string, canonical: string): Promise<string> {
  const key = await importHmacKey(secret);
  const sig = await window.crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(canonical)
  );
  return bytesToHex(sig);
}

async function decryptStatePayload(
  secret: string,
  env: { e2e?: number; iv?: string; ct?: string }
): Promise<Record<string, any>> {
  const rawHash = await window.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(secret)
  );
  const aesKey = await window.crypto.subtle.importKey(
    "raw",
    rawHash,
    { name: "AES-GCM" },
    false,
    ["decrypt"]
  );
  const iv = base64ToBytes(env.iv || "");
  const ct = base64ToBytes(env.ct || "");
  const plain = await window.crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    aesKey,
    ct
  );
  return JSON.parse(new TextDecoder().decode(plain)) as Record<string, any>;
}

export class RemoteTransport {
  private ws: WebSocket | null = null;
  private eventSource: EventSource | null = null;
  private lanConnected = false;
  private cloudState: Record<string, any> = {};
  private config: PairingConfig;
  private heartbeatTimer: number | null = null;

  constructor(
    initialConfig: PairingConfig,
    private readonly onState: (state: any) => void,
    private readonly onFft: (bands: number[]) => void,
    private readonly onStatus: (info: { mode: "lan" | "cloud" | "disconnected"; label: string; error?: string }) => void
  ) {
    this.config = initialConfig;
  }

  getConfig(): PairingConfig {
    return this.config;
  }

  updateConfig(next: Partial<PairingConfig>): void {
    this.config = { ...this.config, ...next };
    if (next.room !== undefined) localStorage.setItem("mi_room", this.config.room);
    if (next.lanUrl !== undefined) localStorage.setItem("mi_lan", this.config.lanUrl);
    if (next.pairingKey !== undefined) localStorage.setItem("mi_key", this.config.pairingKey);
    if (next.token !== undefined) localStorage.setItem("mi_token", this.config.token);
    this.connect();
  }

  connect(): void {
    this.disconnect();
    if (!this.config.room && !this.config.lanUrl) {
      this.onStatus({ mode: "disconnected", label: "Scan Desktop QR to Pair" });
      return;
    }
    if (!this.config.pairingKey) {
      this.onStatus({
        mode: "disconnected",
        label: "E2EE Key Required",
        error: "Scan the updated Desktop QR code to establish end-to-end encrypted sync.",
      });
      return;
    }

    if (this.config.lanUrl) {
      this.connectLan();
    }
    if (this.config.room) {
      this.connectCloud();
      this.startPresenceHeartbeat();
    }
  }

  disconnect(): void {
    this.lanConnected = false;
    this.cloudState = {};
    if (this.heartbeatTimer) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
  }

  private async decodeIncomingState(raw: Record<string, any>): Promise<Record<string, any> | null> {
    if (raw && raw.e2e === 1 && typeof raw.iv === "string" && typeof raw.ct === "string") {
      if (!this.config.pairingKey) {
        this.onStatus({
          mode: "disconnected",
          label: "E2EE Key Missing",
          error: "Scan Desktop QR to decrypt state.",
        });
        return null;
      }
      try {
        return await decryptStatePayload(this.config.pairingKey, raw);
      } catch {
        this.onStatus({
          mode: "disconnected",
          label: "Verification Failed",
          error: "Pairing key mismatch or tampered packet detected. Re-scan Desktop QR.",
        });
        return null;
      }
    }
    return raw;
  }

  private connectLan(): void {
    try {
      const wsUrl = this.config.lanUrl.replace(/^http/i, "ws");
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = async () => {
        this.lanConnected = true;
        this.onStatus({ mode: "lan", label: "LAN E2EE (<5ms)" });
        if (this.config.room && this.config.pairingKey) {
          const ts = Date.now();
          const sig = await signHmac(
            this.config.pairingKey,
            `pair-v1|${this.config.deviceId}|${this.config.room}|${ts}`
          );
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: this.config.token ? "auth" : "pair",
                deviceId: this.config.deviceId,
                label: navigator.userAgent.includes("Android") ? "Android Phone" : "Mobile Remote",
                room: this.config.room,
                ts,
                sig,
              })
            );
          }
        }
      };

      ws.onmessage = async (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === "state") {
            const decoded = await this.decodeIncomingState(msg);
            if (decoded) this.onState(decoded);
          } else if (msg.type === "fft" && Array.isArray(msg.bands)) {
            this.onFft(msg.bands);
          } else if (msg.type === "pair_result") {
            if (msg.ok && msg.token) {
              this.config.token = msg.token;
              localStorage.setItem("mi_token", msg.token);
            } else if (msg.error) {
              this.onStatus({ mode: "lan", label: "Pairing blocked", error: msg.error });
            }
          } else if (msg.type === "error") {
            if (msg.error === "room_busy") {
              this.onStatus({
                mode: "disconnected",
                label: "Room locked by another phone",
                error: "Another phone is currently active in this room.",
              });
            } else if (msg.error === "invalid_signature" || msg.error === "stale_timestamp") {
              this.onStatus({
                mode: "disconnected",
                label: "Auth rejected",
                error: "Security signature rejected. Re-scan Desktop QR.",
              });
            }
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        this.lanConnected = false;
        this.ws = null;
        if (this.config.room) {
          this.onStatus({ mode: "cloud", label: "Cloud E2EE" });
        } else {
          this.onStatus({ mode: "disconnected", label: "Disconnected" });
        }
      };
    } catch {
      this.lanConnected = false;
    }
  }

  private connectCloud(): void {
    const streamUrl = `${this.config.dbUrl}/rooms/${encodeURIComponent(this.config.room)}/state.json`;
    try {
      const es = new EventSource(streamUrl);
      this.eventSource = es;

      const applyCloudEvent = async (isPatch: boolean, ev: MessageEvent) => {
        if (!ev.data || ev.data === "null") return;
        try {
          const parsed = JSON.parse(ev.data);
          const relPath = typeof parsed.path === "string" ? parsed.path : "/";
          const data = parsed.data !== undefined ? parsed.data : parsed;

          if (relPath === "/" || relPath === "") {
            if (data && typeof data === "object") {
              this.cloudState = isPatch ? { ...this.cloudState, ...data } : { ...data };
            }
          } else {
            const parts = relPath.split("/").filter(Boolean);
            if (parts.length === 1) {
              if (data === null) {
                delete this.cloudState[parts[0]];
              } else if (isPatch && typeof data === "object" && typeof this.cloudState[parts[0]] === "object") {
                this.cloudState[parts[0]] = { ...this.cloudState[parts[0]], ...data };
              } else {
                this.cloudState[parts[0]] = data;
              }
            }
          }

          if (!this.lanConnected && Object.keys(this.cloudState).length > 0) {
            const decoded = await this.decodeIncomingState(this.cloudState);
            if (decoded) {
              this.onState(decoded);
              this.onStatus({ mode: "cloud", label: "Cloud E2EE" });
            }
          }
        } catch {
          // ignore
        }
      };

      es.addEventListener("put", (ev) => { applyCloudEvent(false, ev as MessageEvent); });
      es.addEventListener("patch", (ev) => { applyCloudEvent(true, ev as MessageEvent); });
    } catch {
      // ignore SSE fallback failure
    }
  }

  private startPresenceHeartbeat(): void {
    const beat = () => {
      if (!this.config.room) return;
      const url = `${this.config.dbUrl}/rooms/${encodeURIComponent(this.config.room)}/activeClient.json`;
      fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: this.config.deviceId,
          label: "Mobile PWA",
          ts: Date.now(),
        }),
      }).catch(() => {});
    };
    beat();
    this.heartbeatTimer = window.setInterval(beat, 20_000);
  }

  async sendCommand(cmd: string, extra: Record<string, unknown> = {}): Promise<void> {
    if (!this.config.pairingKey) {
      throw new Error("Missing E2EE pairing key. Re-scan Desktop QR.");
    }
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const ts = Date.now();
    const sessionId = typeof extra.sessionId === "string" ? extra.sessionId : "";
    const sig = await signHmac(
      this.config.pairingKey,
      `v1|${id}|${cmd}|${ts}|${this.config.deviceId}|${sessionId}|${stableSerialize(
        extra.value ?? null
      )}`
    );

    const payload = {
      id,
      cmd,
      ts,
      deviceId: this.config.deviceId,
      token: this.config.token || undefined,
      room: this.config.room || undefined,
      sig,
      ...extra,
    };

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
      return;
    }

    if (this.config.room) {
      const url = `${this.config.dbUrl}/rooms/${encodeURIComponent(this.config.room)}/command.json`;
      await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    }
  }

  async uploadDropFile(file: File, onProgress?: (pct: number) => void): Promise<any> {
    if (!this.config.lanUrl) {
      throw new Error("Connect on same Wi-Fi (LAN) to upload files up to 50 MB");
    }
    if (!this.config.pairingKey) {
      throw new Error("Missing E2EE pairing key");
    }
    const pathname = "/api/drop/upload";
    const ts = Date.now();
    const sig = await signHmac(
      this.config.pairingKey,
      `http-v1|POST|${pathname}|${this.config.deviceId}|${ts}`
    );
    const url = `${this.config.lanUrl}${pathname}`;
    onProgress?.(20);
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "X-Room-Code": this.config.room,
        "X-Device-Id": this.config.deviceId,
        "X-Device-Token": this.config.token,
        "X-Request-Ts": String(ts),
        "X-Request-Sig": sig,
        "X-File-Name": encodeURIComponent(file.name),
      },
      body: file,
    });
    onProgress?.(100);
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: "Upload failed" }));
      throw new Error(err.error || "Upload failed");
    }
    return res.json();
  }

  async downloadSignedPath(pathname: string, filename: string, fallbackDataUrl?: string): Promise<void> {
    let blobUrl = "";
    let signedUrl = "";
    try {
      if (this.config.lanUrl && this.config.pairingKey) {
        const ts = Date.now();
        const sig = await signHmac(
          this.config.pairingKey,
          `http-v1|GET|${pathname}|${this.config.deviceId}|${ts}`
        );
        signedUrl = `${this.config.lanUrl}${pathname}?room=${encodeURIComponent(
          this.config.room
        )}&deviceId=${encodeURIComponent(this.config.deviceId)}&token=${encodeURIComponent(
          this.config.token
        )}&ts=${ts}&sig=${sig}`;
        const res = await fetch(signedUrl);
        if (res.ok) {
          const blob = await res.blob();
          blobUrl = URL.createObjectURL(blob);
        }
      }
    } catch {
      // LAN fetch may be blocked by HTTPS mixed-content; fall through to fallbackDataUrl or direct open
    }

    const href = blobUrl || fallbackDataUrl;
    if (!href) {
      if (signedUrl) {
        window.open(signedUrl, "_blank", "noopener");
      }
      return;
    }
    const a = document.createElement("a");
    a.href = href;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (blobUrl) setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
  }
}
