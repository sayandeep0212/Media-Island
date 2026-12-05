import React, { useEffect, useState } from "react";
import { FolderOpen, Plus, Send, Trash2 } from "lucide-react";

function fmtSize(b: number): string {
  if (b > 1_048_576) return `${(b / 1_048_576).toFixed(1)} MB`;
  if (b > 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} B`;
}

export const DropModule: React.FC = () => {
  const [items, setItems] = useState<any[]>([]);
  const [info, setInfo] = useState<any>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    window.island.dropList().then(setItems);
    window.island.getAppInfo().then(setInfo);
    return window.island.on("drop:changed", setItems);
  }, []);

  const offerFiles = async (paths: string[]) => {
    const res = await window.island.dropOfferPc(paths);
    if (res.rejected.length) setNotice(res.rejected[0]);
    else if (res.added.length) setNotice(`Ready to download on phone (${res.added.length} file)`);
  };

  return (
    <div
      style={{ display: "flex", flexDirection: "column", gap: 10, height: "100%" }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const paths = Array.from(e.dataTransfer.files)
          .map((f: any) => f.path)
          .filter(Boolean);
        if (paths.length) offerFiles(paths);
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
          LAN Endpoint: <code>{info?.lanUrl || "http://localhost:47890"}</code> · 50 MB max · 24h auto-expiry
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <button
            type="button"
            className="pill-btn"
            onClick={() => window.island.dropOpenFolder()}
          >
            <FolderOpen size={12} /> Received Folder
          </button>
          <button
            type="button"
            className="pill-btn active"
            onClick={async () => {
              const picked = await window.island.pickFiles(true);
              if (picked.length) offerFiles(picked);
            }}
          >
            <Plus size={12} /> Send to Phone
          </button>
        </div>
      </div>

      {notice && <div style={{ fontSize: 11, color: "var(--accent)" }}>{notice}</div>}

      <div className="card" style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
        {items.length === 0 ? (
          <div style={{ margin: "auto", textAlign: "center", color: "var(--muted)", fontSize: 12 }}>
            <Send size={22} style={{ marginBottom: 6, opacity: 0.7 }} />
            <div>Drop files here to share directly over Wi-Fi/LAN with your phone, or upload from the Mobile PWA Drop tab.</div>
          </div>
        ) : (
          items.map((item) => (
            <div
              key={item.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "7px 10px",
                borderRadius: 10,
                background: "rgba(255,255,255,0.035)",
              }}
            >
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{item.fileName}</div>
                <div style={{ fontSize: 10.5, color: "var(--muted)" }}>
                  {item.direction === "pc-to-phone" ? "PC -> Phone" : "Phone -> PC"} · {fmtSize(item.sizeBytes)} · {item.status}
                </div>
              </div>
              <button
                type="button"
                className="btn-icon"
                style={{ width: 26, height: 26 }}
                onClick={() => window.island.dropRemove(item.id)}
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default DropModule;
