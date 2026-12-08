import React, { useEffect, useRef, useState } from "react";
import {
  Battery,
  BatteryCharging,
  Bluetooth,
  Cpu,
  Gamepad2,
  HardDrive,
  Headphones,
  RefreshCw,
  Trash2,
  Volume2,
  VolumeX,
  Watch,
  Wifi,
} from "lucide-react";
import type { AudioDevice, BluetoothDevice, SystemStatus } from "../types";

const Sparkline: React.FC<{ data: number[]; max?: number; color: string }> = ({
  data,
  max = 100,
  color,
}) => {
  if (data.length < 2) return null;
  const w = 130;
  const h = 30;
  const ceiling = Math.max(1, max, ...data);
  const pts = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * w;
      const y = h - (Math.min(ceiling, v) / ceiling) * (h - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg width={w} height={h} style={{ display: "block", width: "100%" }}>
      <polyline fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" points={pts} />
    </svg>
  );
};

function fmtRate(bps: number): string {
  if (bps > 1_000_000) return `${(bps / 1_000_000).toFixed(1)} MB/s`;
  if (bps > 1000) return `${Math.round(bps / 1000)} KB/s`;
  return `${Math.round(bps)} B/s`;
}

export const SystemModule: React.FC<{ systemStatus: SystemStatus | null }> = ({ systemStatus }) => {
  const [devices, setDevices] = useState<AudioDevice[]>([]);
  const [btDevices, setBtDevices] = useState<BluetoothDevice[]>([]);
  const [btScanning, setBtScanning] = useState(false);
  const [cpuHist, setCpuHist] = useState<number[]>([]);
  const [ramHist, setRamHist] = useState<number[]>([]);
  const [netDownHist, setNetDownHist] = useState<number[]>([]);
  const [volDraft, setVolDraft] = useState<number | null>(null);
  const lastHistAtRef = useRef(0);
  const volSendTimerRef = useRef<number | null>(null);
  const latestVolRef = useRef<number>(50);

  useEffect(() => {
    window.island.listAudioDevices().then(setDevices).catch(() => {});
    window.island.listBluetoothDevices(false).then(setBtDevices).catch(() => {});
    return () => {
      if (volSendTimerRef.current) window.clearTimeout(volSendTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!systemStatus) return;
    const now = Date.now();
    if (now - lastHistAtRef.current < 1500) return;
    lastHistAtRef.current = now;
    setCpuHist((h) => [...h.slice(-23), systemStatus.cpuPct]);
    setRamHist((h) => [...h.slice(-23), systemStatus.ramPct]);
    setNetDownHist((h) => [...h.slice(-23), systemStatus.netDownBps]);
  }, [systemStatus?.cpuPct, systemStatus?.ramPct, systemStatus?.netDownBps]);

  const handleVolumeSlide = (nextVal: number) => {
    setVolDraft(nextVal);
    latestVolRef.current = nextVal;
    if (!volSendTimerRef.current) {
      volSendTimerRef.current = window.setTimeout(() => {
        volSendTimerRef.current = null;
        window.island.setVolume(latestVolRef.current);
      }, 45);
    }
  };

  const commitVolumeSlide = () => {
    if (volSendTimerRef.current) {
      window.clearTimeout(volSendTimerRef.current);
      volSendTimerRef.current = null;
    }
    if (volDraft !== null) {
      window.island.setVolume(volDraft);
      setVolDraft(null);
    }
  };

  const s = systemStatus;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
      {/* BATTERY & POWER */}
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 12, fontWeight: 600 }}>Power & Battery</span>
          {s?.pluggedIn ? (
            <BatteryCharging size={15} color="#10b981" />
          ) : (
            <Battery size={15} color="var(--accent)" />
          )}
        </div>
        <div style={{ fontSize: 20, fontWeight: 700 }}>
          {s?.hasBattery && s.batteryPct >= 0 ? `${Math.round(s.batteryPct)}%` : "AC Power"}
        </div>
        <div style={{ height: 6, borderRadius: 99, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
          <div
            style={{
              height: "100%",
              width: `${s?.hasBattery ? Math.max(0, s.batteryPct) : 100}%`,
              background: s?.pluggedIn ? "#10b981" : "var(--accent)",
            }}
          />
        </div>
        <div style={{ fontSize: 11, color: "var(--muted)" }}>
          {s?.pluggedIn
            ? "Plugged in"
            : s?.batterySecondsRemaining && s.batterySecondsRemaining > 0
            ? `~${Math.round(s.batterySecondsRemaining / 60)} min remaining`
            : "Discharging"}
        </div>
      </div>

      {/* NETWORK */}
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 5 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 12, fontWeight: 600 }}>
            {s?.netSsid ? `${s.netSsid}` : s?.netType || "Network"}
          </span>
          <Wifi size={15} color="var(--accent)" />
        </div>
        <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
          ↓ {fmtRate(s?.netDownBps ?? 0)} · ↑ {fmtRate(s?.netUpBps ?? 0)}
          {s?.netLinkMbps ? ` · ${s.netLinkMbps} Mbps` : ""}
        </div>
        <Sparkline data={netDownHist} max={500_000} color="#22d3ee" />
      </div>

      {/* PERFORMANCE */}
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 12, fontWeight: 600 }}>Performance</span>
          <Cpu size={14} color="#a855f7" />
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5 }}>
          <span>CPU {Math.round(s?.cpuPct ?? 0)}%</span>
          <span>
            RAM {s?.ramUsedGb?.toFixed(1) ?? 0}/{s?.ramTotalGb?.toFixed(0) ?? 0} GB ({Math.round(s?.ramPct ?? 0)}%)
          </span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <Sparkline data={cpuHist} max={100} color="#22d3ee" />
          <Sparkline data={ramHist} max={100} color="#a855f7" />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "var(--muted)" }}>
          <HardDrive size={12} />
          <span>
            C: {s?.diskUsedGb?.toFixed(0) ?? 0}/{s?.diskTotalGb?.toFixed(0) ?? 0} GB ({Math.round(s?.diskPct ?? 0)}%)
          </span>
        </div>
      </div>

      {/* AUDIO OUTPUT & VOLUME */}
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 12, fontWeight: 600 }}>Master Volume</span>
          <button
            type="button"
            className="btn-icon"
            style={{ width: 26, height: 26 }}
            onClick={() => window.island.setMute(!(s?.muted ?? false))}
          >
            {s?.muted ? <VolumeX size={14} color="var(--danger)" /> : <Volume2 size={14} />}
          </button>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            type="range"
            min={0}
            max={100}
            value={volDraft ?? Math.max(0, s?.volume ?? 50)}
            onChange={(e) => handleVolumeSlide(Number(e.target.value))}
            onPointerUp={commitVolumeSlide}
            onMouseUp={commitVolumeSlide}
            onTouchEnd={commitVolumeSlide}
            style={{ flex: 1, accentColor: "var(--accent)" }}
          />
          <span style={{ fontSize: 12, fontWeight: 600, width: 34, textAlign: "right" }}>
            {s?.muted ? "Mute" : `${Math.round(volDraft ?? s?.volume ?? 0)}%`}
          </span>
        </div>

        <select
          className="text-input"
          style={{ width: "100%", fontSize: 11 }}
          value={devices.find((d) => d.isDefault)?.id || ""}
          onChange={async (e) => {
            await window.island.setAudioDevice(e.target.value);
            window.island.listAudioDevices().then(setDevices);
          }}
        >
          {devices.length === 0 ? (
            <option value="">Default Windows Output</option>
          ) : (
            devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))
          )}
        </select>
      </div>

      {/* BLUETOOTH CONNECTED DEVICES & RECORDS */}
      <div className="card" style={{ gridColumn: "1 / -1", display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600 }}>
            <Bluetooth size={14} color="#38bdf8" />
            Bluetooth Devices & Records
            <span style={{ fontSize: 10.5, color: "var(--muted)", fontWeight: 500 }}>
              ({btDevices.filter((d) => d.connected).length} connected · {btDevices.length} recorded)
            </span>
          </span>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              className="pill-btn"
              style={{ fontSize: 10.5, padding: "2px 8px" }}
              onClick={async () => {
                setBtScanning(true);
                try {
                  const list = await window.island.listBluetoothDevices(true);
                  setBtDevices(list);
                } finally {
                  setBtScanning(false);
                }
              }}
            >
              <RefreshCw size={10} className={btScanning ? "vinyl-spin" : ""} /> Scan
            </button>
            {btDevices.some((d) => !d.connected) && (
              <button
                type="button"
                className="pill-btn"
                style={{ fontSize: 10.5, padding: "2px 8px" }}
                onClick={() => window.island.clearBluetoothRecords().then(setBtDevices)}
                title="Clear disconnected records"
              >
                <Trash2 size={10} /> Clear Old
              </button>
            )}
          </div>
        </div>

        {btDevices.length === 0 ? (
          <div style={{ fontSize: 11, color: "var(--muted)" }}>
            No Bluetooth devices connected or recorded yet. Pair headphones, speakers, or peripherals in Windows Bluetooth settings.
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6 }}>
            {btDevices.slice(0, 6).map((dev) => {
              const IconComp =
                dev.category === "audio"
                  ? Headphones
                  : dev.category === "input"
                  ? Gamepad2
                  : dev.category === "wearable"
                  ? Watch
                  : Bluetooth;
              return (
                <div
                  key={dev.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "6px 9px",
                    borderRadius: 10,
                    background: dev.connected ? "rgba(56,189,248,0.09)" : "rgba(255,255,255,0.04)",
                    border: `1px solid ${dev.connected ? "rgba(56,189,248,0.28)" : "rgba(255,255,255,0.07)"}`,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                    <IconComp size={14} color={dev.connected ? "#38bdf8" : "#64748b"} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 11.5, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {dev.name}
                      </div>
                      <div style={{ fontSize: 9.5, color: dev.connected ? "#34d399" : "var(--muted)" }}>
                        {dev.connected ? "Connected" : dev.lastSeenAt ? `Last seen ${new Date(dev.lastSeenAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Paired"}
                      </div>
                    </div>
                  </div>

                  {dev.batteryPct >= 0 ? (
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        fontSize: 11,
                        fontWeight: 700,
                        padding: "2px 7px",
                        borderRadius: 99,
                        background: dev.batteryPct <= 20 ? "rgba(244,63,94,0.2)" : "rgba(16,185,129,0.18)",
                        color: dev.batteryPct <= 20 ? "#fb7185" : "#34d399",
                        flexShrink: 0,
                      }}
                    >
                      <Battery size={11} />
                      <span>{dev.batteryPct}%</span>
                    </div>
                  ) : (
                    <span style={{ fontSize: 9.5, color: "var(--muted)", flexShrink: 0 }}>
                      {dev.connected ? "Active" : "Offline"}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default SystemModule;
