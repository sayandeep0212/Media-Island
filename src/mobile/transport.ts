export interface PairingConfig {
  room: string;
  lanUrl: string;
  deviceId: string;
  token: string;
  dbUrl: string;
}

const DEFAULT_DB_URL = "https://media-island-default-rtdb.firebaseio.com";

export function loadPairingConfig(): PairingConfig {
  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get("room") || "";
  const urlLan = params.get("lan") || "";

  let deviceId = localStorage.getItem("mi_device_id");
  if (!deviceId) {
    deviceId = `phone_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem("mi_device_id", deviceId);
  }

  const savedRoom = localStorage.getItem("mi_room") || "";
  const savedLan = localStorage.getItem("mi_lan") || "";
  const savedToken = localStorage.getItem("mi_token") || "";

  const room = (urlRoom || savedRoom).trim();
  const lanUrl = (
    urlLan ||
    (window.location.port === "47890" ? window.location.origin : savedLan)
  ).replace(/\/+$/, "");

  if (urlRoom) localStorage.setItem("mi_room", room);
  if (urlLan) localStorage.setItem("mi_lan", lanUrl);

  return {
    room,
    lanUrl,
    deviceId,
    token: savedToken,
    dbUrl: DEFAULT_DB_URL,
  };
}

export class RemoteTransport {
  private ws: WebSocket | null = null;
  private eventSource: EventSource | null = null;
  private lanConnected = false;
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
    if (next.token !== undefined) localStorage.setItem("mi_token", this.config.token);
    this.connect();
  }

  connect(): void {
    this.disconnect();
    if (!this.config.room && !this.config.lanUrl) {
      this.onStatus({ mode: "disconnected", label: "Scan Desktop QR to Pair" });
      return;
    }

    // Attempt direct LAN WebSocket first when LAN URL is available
    if (this.config.lanUrl) {
      this.connectLan();
    }
    // Always maintain Cloud Firebase RTDB fallback when room ID exists
    if (this.config.room) {
      this.connectCloud();
      this.startPresenceHeartbeat();
    }
  }

  disconnect(): void {
    this.lanConnected = false;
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

  private connectLan(): void {
    try {
      const wsUrl = this.config.lanUrl.replace(/^http/i, "ws");
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.lanConnected = true;
        this.onStatus({ mode: "lan", label: "LAN Direct (<5ms)" });
        if (this.config.room && !this.config.token) {
          ws.send(
            JSON.stringify({
              type: "pair",
              deviceId: this.config.deviceId,
              label: navigator.userAgent.includes("Android") ? "Android Phone" : "Mobile Remote",
              room: this.config.room,
            })
          );
        }
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === "state") {
            this.onState(msg);
          } else if (msg.type === "fft" && Array.isArray(msg.bands)) {
            this.onFft(msg.bands);
          } else if (msg.type === "pair_result") {
            if (msg.ok && msg.token) {
              this.config.token = msg.token;
              localStorage.setItem("mi_token", msg.token);
            } else if (msg.error) {
              this.onStatus({ mode: "lan", label: "Pairing blocked", error: msg.error });
            }
          } else if (msg.type === "error" && msg.error === "room_busy") {
            this.onStatus({
              mode: "disconnected",
              label: "Room locked by another phone",
              error: "Another phone is currently active in this room.",
            });
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        this.lanConnected = false;
        this.ws = null;
        if (this.config.room) {
          this.onStatus({ mode: "cloud", label: "Cloud Sync" });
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

      const handleEvent = (ev: MessageEvent) => {
        if (!ev.data || ev.data === "null") return;
        try {
          const parsed = JSON.parse(ev.data);
          const data = parsed.data !== undefined ? parsed.data : parsed;
          if (data && typeof data === "object" && !this.lanConnected) {
            this.onState(data);
            this.onStatus({ mode: "cloud", label: "Cloud Sync" });
          }
        } catch {
          // ignore
        }
      };

      es.addEventListener("put", handleEvent);
      es.addEventListener("patch", handleEvent);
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
    const payload = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      cmd,
      ts: Date.now(),
      deviceId: this.config.deviceId,
      token: this.config.token || undefined,
      room: this.config.room || undefined,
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
    const url = `${this.config.lanUrl}/api/drop/upload`;
    onProgress?.(20);
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "X-Room-Code": this.config.room,
        "X-Device-Id": this.config.deviceId,
        "X-Device-Token": this.config.token,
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

  getDropDownloadUrl(itemId: string): string {
    return `${this.config.lanUrl}/api/drop/download/${encodeURIComponent(itemId)}?room=${encodeURIComponent(
      this.config.room
    )}&deviceId=${encodeURIComponent(this.config.deviceId)}&token=${encodeURIComponent(this.config.token)}`;
  }

  getScreenshotDownloadUrl(): string {
    if (!this.config.lanUrl) return "";
    return `${this.config.lanUrl}/api/screenshot/latest?room=${encodeURIComponent(
      this.config.room
    )}&deviceId=${encodeURIComponent(this.config.deviceId)}&token=${encodeURIComponent(this.config.token)}`;
  }
}
