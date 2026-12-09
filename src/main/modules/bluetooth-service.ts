import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import type { BluetoothDevice } from "../../shared/protocol";

interface RawBtNode {
  instanceId: string;
  desc: string;
  className: string;
  address: string;
  containerId: string;
  friendlyName: string;
  connected: boolean;
  batteryPct: number;
}

const NOISE_NAME_RE =
  /^(Bluetooth Device|Microsoft Bluetooth.*|Device Information Service|Generic Access Profile|Generic Attribute Profile|Battery Service|Human Interface Device Service|PnP Information|Bluetooth Low Energy GATT.*|System.*|Root\s.*|HID-compliant.*)$/i;

function cleanDeviceName(raw: string): string {
  return raw
    .replace(/\s+(Hands-Free(\s+AG)?(\s+Audio)?|Avrcp Transport|Stereo|A2dp|LE Audio)$/i, "")
    .replace(/^Bluetooth\s+LE\s+Device\s+/i, "")
    .trim();
}

function inferCategory(name: string, className: string): BluetoothDevice["category"] {
  const lower = `${name} ${className}`.toLowerCase();
  if (/(mouse|keyboard|trackpad|gamepad|controller|hid)/i.test(lower)) return "input";
  if (/(watch|band|fit|ring)/i.test(lower)) return "wearable";
  if (/(audio|media|head|buds|airpod|ear|speaker|sound|sony|jbl|bose|wings|boat|tws)/i.test(lower))
    return "audio";
  return "peripheral";
}

export function parsePnputilBluetoothOutput(raw: string, nowMs = Date.now()): BluetoothDevice[] {
  const blocks = raw.split(/\r?\n\s*\r?\n(?=\s*Instance ID:)/i);
  const nodes: RawBtNode[] = [];

  for (const block of blocks) {
    const idMatch = block.match(/Instance ID:\s*(.+)/i);
    if (!idMatch) continue;
    const instanceId = idMatch[1].trim();
    if (!/^(BTHENUM|BTHLE|BTHLEDevice|BTH)\\/i.test(instanceId)) continue;
    // Skip local radio / root enumerator entries
    if (/^BTH\\MS_BTHBRB|^BTH\\MS_RFCOMM|^BTH\\MS_BTHLE|^BTH\\MS_BTHPAN/i.test(instanceId)) {
      continue;
    }

    const desc = block.match(/Device Description:\s*(.+)/i)?.[1]?.trim() || "";
    const className = block.match(/Class Name:\s*(.+)/i)?.[1]?.trim() || "";
    const address =
      block.match(/DEVPKEY_Bluetooth_DeviceAddress[^:]*:\s*\r?\n\s*([0-9a-fA-F:_-]+)/i)?.[1]?.trim() ||
      "";
    const containerId =
      block.match(/DEVPKEY_Device_ContainerId[^:]*:\s*\r?\n\s*(\{[^}]+\})/i)?.[1]?.trim() || "";
    const friendlyName =
      block.match(/DEVPKEY_Device_FriendlyName[^:]*:\s*\r?\n\s*(.+)/i)?.[1]?.trim() ||
      block.match(/DEVPKEY_NAME[^:]*:\s*\r?\n\s*(.+)/i)?.[1]?.trim() ||
      desc;

    const connMatch = block.match(/\{83da6326-97a6-4088-9453-a1923f573b29\}\[15\][^:]*:\s*\r?\n\s*(TRUE|FALSE)/i);
    const connected = connMatch?.[1]?.toUpperCase() === "TRUE";

    const batMatch = block.match(
      /\{104ea319-6ee2-4701-bd47-8ddbf425bbe5\}\[2\][^:]*:\s*\r?\n\s*(?:0x[0-9a-fA-F]+\s*\((\d+)\)|(\d+))/i
    );
    const batteryPct = batMatch ? Number(batMatch[1] ?? batMatch[2] ?? -1) : -1;

    nodes.push({
      instanceId,
      desc,
      className,
      address: address.toUpperCase(),
      containerId: containerId.toLowerCase(),
      friendlyName,
      connected,
      batteryPct: Number.isFinite(batteryPct) && batteryPct >= 0 && batteryPct <= 100 ? batteryPct : -1,
    });
  }

  const grouped = new Map<string, BluetoothDevice>();

  for (const node of nodes) {
    const key =
      node.address ||
      (node.containerId && node.containerId !== "{00000000-0000-0000-ffff-ffffffffffff}"
        ? node.containerId
        : "");
    if (!key) continue;

    const cleaned = cleanDeviceName(node.friendlyName || node.desc);
    if (!cleaned || NOISE_NAME_RE.test(cleaned)) continue;

    const existing = grouped.get(key);
    const cat = inferCategory(cleaned, node.className);
    if (!existing) {
      grouped.set(key, {
        id: key,
        name: cleaned,
        address: node.address,
        connected: node.connected,
        batteryPct: node.batteryPct,
        category: cat,
        lastSeenAt: node.connected ? nowMs : 0,
      });
    } else {
      existing.connected = existing.connected || node.connected;
      if (node.connected) existing.lastSeenAt = nowMs;
      if (node.batteryPct >= 0) existing.batteryPct = node.batteryPct;
      if (existing.category === "peripheral" && cat !== "peripheral") existing.category = cat;
      // Prefer shorter base device name over service descriptor
      if (cleaned.length < existing.name.length && !NOISE_NAME_RE.test(cleaned)) {
        existing.name = cleaned;
      }
    }
  }

  return Array.from(grouped.values()).sort((a, b) => {
    if (a.connected !== b.connected) return a.connected ? -1 : 1;
    if ((a.batteryPct >= 0) !== (b.batteryPct >= 0)) return a.batteryPct >= 0 ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export class BluetoothService {
  private cacheFile: string;
  private records: Map<string, BluetoothDevice> = new Map();
  private lastRefreshAt = 0;
  private inFlight: Promise<BluetoothDevice[]> | null = null;

  constructor(userDataDir: string) {
    this.cacheFile = path.join(userDataDir, "bluetooth-records.json");
    this.loadRecords();
  }

  private loadRecords(): void {
    try {
      if (!fs.existsSync(this.cacheFile)) return;
      const list = JSON.parse(fs.readFileSync(this.cacheFile, "utf8")) as BluetoothDevice[];
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item?.id && item?.name) {
            this.records.set(item.id, { ...item, connected: false });
          }
        }
      }
    } catch {
      // ignore
    }
  }

  private saveRecords(): void {
    try {
      fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true });
      const list = Array.from(this.records.values()).slice(0, 30);
      fs.writeFileSync(this.cacheFile, JSON.stringify(list, null, 2), "utf8");
    } catch {
      // ignore
    }
  }

  async listDevices(force = false): Promise<BluetoothDevice[]> {
    if (!force && Date.now() - this.lastRefreshAt < 45_000 && this.lastRefreshAt > 0) {
      return this.sortedSnapshot();
    }
    if (this.inFlight) {
      return force ? this.inFlight : this.sortedSnapshot();
    }

    this.inFlight = (async () => {
      try {
        const scanned =
          process.platform === "win32"
            ? await this.scanWindowsPnputil()
            : await this.scanLinuxBluetoothctl();
        const now = Date.now();
        const liveIds = new Set(scanned.map((d) => d.id));

        for (const [id, prev] of this.records) {
          if (!liveIds.has(id)) {
            this.records.set(id, { ...prev, connected: false });
          }
        }
        for (const dev of scanned) {
          const prev = this.records.get(dev.id);
          this.records.set(dev.id, {
            ...dev,
            batteryPct: dev.batteryPct >= 0 ? dev.batteryPct : prev?.batteryPct ?? -1,
            lastSeenAt: dev.connected ? now : prev?.lastSeenAt || 0,
          });
        }
        this.lastRefreshAt = now;
        this.saveRecords();
      } catch {
        // return cached records
      }
      return this.sortedSnapshot();
    })();

    if (!force && this.records.size > 0) {
      this.inFlight.finally(() => {
        this.inFlight = null;
      });
      return this.sortedSnapshot();
    }

    try {
      return await this.inFlight;
    } finally {
      this.inFlight = null;
    }
  }

  clearDisconnectedRecords(): BluetoothDevice[] {
    for (const [id, dev] of this.records) {
      if (!dev.connected) this.records.delete(id);
    }
    this.saveRecords();
    return this.sortedSnapshot();
  }

  private sortedSnapshot(): BluetoothDevice[] {
    return Array.from(this.records.values()).sort((a, b) => {
      if (a.connected !== b.connected) return a.connected ? -1 : 1;
      if (b.lastSeenAt !== a.lastSeenAt) return b.lastSeenAt - a.lastSeenAt;
      return a.name.localeCompare(b.name);
    });
  }

  private execPnputil(args: string[]): Promise<string> {
    return new Promise((resolve) => {
      execFile(
        "pnputil.exe",
        args,
        { windowsHide: true, maxBuffer: 2 * 1024 * 1024, timeout: 4000 },
        (_err, stdout) => resolve(stdout || "")
      );
    });
  }

  private async scanWindowsPnputil(): Promise<BluetoothDevice[]> {
    // Fast targeted discovery without dumping /properties for every non-BT device on Windows
    const [btRaw, mediaConnectedRaw] = await Promise.all([
      this.execPnputil(["/enum-devices", "/class", "Bluetooth"]),
      this.execPnputil(["/enum-devices", "/connected", "/class", "MEDIA"]),
    ]);

    const combined = `${btRaw}\n${mediaConnectedRaw}`;
    const idMatches = combined.matchAll(/Instance ID:\s*((?:BTHENUM|BTHLE|BTHLEDevice)\\[^\r\n]+)/gi);
    const uniqueIds = Array.from(new Set(Array.from(idMatches, (m) => m[1].trim()))).slice(0, 12);
    if (uniqueIds.length === 0) return [];

    const propChunks = await Promise.all(
      uniqueIds.map((id) => this.execPnputil(["/enum-devices", "/instanceid", id, "/properties"]))
    );
    return parsePnputilBluetoothOutput(propChunks.join("\n\n"));
  }

  private scanLinuxBluetoothctl(): Promise<BluetoothDevice[]> {
    return new Promise((resolve) => {
      execFile(
        "bluetoothctl",
        ["devices", "Connected"],
        { timeout: 4000 },
        (_err, stdout) => {
          if (!stdout) return resolve([]);
          const now = Date.now();
          const out: BluetoothDevice[] = [];
          for (const line of stdout.split(/\r?\n/)) {
            const m = line.match(/^Device\s+([0-9A-Fa-f:]+)\s+(.+)$/);
            if (m) {
              out.push({
                id: m[1].toUpperCase(),
                address: m[1].toUpperCase(),
                name: m[2].trim(),
                connected: true,
                batteryPct: -1,
                category: "peripheral",
                lastSeenAt: now,
              });
            }
          }
          resolve(out);
        }
      );
    });
  }
}
