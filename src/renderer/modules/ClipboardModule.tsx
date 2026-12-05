import React, { useEffect, useMemo, useState } from "react";
import { Copy, Lock, Pause, Pin, Play, Search, Trash2 } from "lucide-react";

export const ClipboardModule: React.FC = () => {
  const [state, setState] = useState<{ items: any[]; paused: boolean; encrypted: boolean }>({
    items: [],
    paused: false,
    encrypted: false,
  });
  const [filter, setFilter] = useState<"all" | "text" | "image" | "link" | "files">("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    window.island.clipboardGet().then(setState);
    return window.island.on("clipboard:changed", setState);
  }, []);

  const counts = useMemo(() => {
    const c = { all: state.items.length, text: 0, image: 0, link: 0, files: 0 };
    for (const i of state.items) {
      if (i.kind === "text") c.text++;
      else if (i.kind === "image") c.image++;
      else if (i.kind === "link") c.link++;
      else if (i.kind === "files") c.files++;
    }
    return c;
  }, [state.items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.items.filter((i) => {
      if (filter !== "all" && i.kind !== filter) return false;
      if (!q) return true;
      return (
        (i.preview || "").toLowerCase().includes(q) ||
        (i.text || "").toLowerCase().includes(q)
      );
    });
  }, [state.items, filter, query]);

  const selected = filtered.find((i) => i.id === selectedId) ?? filtered[0] ?? null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, height: "100%" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        {(
          [
            ["all", `All (${counts.all})`],
            ["text", `Text (${counts.text})`],
            ["image", `Images (${counts.image})`],
            ["link", `Links (${counts.link})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`pill-btn ${filter === id ? "active" : ""}`}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}

        <div style={{ flex: 1, minWidth: 120, position: "relative" }}>
          <Search size={12} style={{ position: "absolute", left: 8, top: 7, color: "var(--muted)" }} />
          <input
            className="text-input"
            style={{ width: "100%", paddingLeft: 24, fontSize: 11 }}
            placeholder="Search clips..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <button
          type="button"
          className={`pill-btn ${state.paused ? "active" : ""}`}
          onClick={() => window.island.clipboardSetPaused(!state.paused)}
        >
          {state.paused ? <Play size={11} /> : <Pause size={11} />}
          <span>{state.paused ? "Paused" : "Active"}</span>
        </button>

        <button
          type="button"
          className="pill-btn"
          onClick={() => window.island.clipboardClear(false)}
        >
          Clear
        </button>

        {state.encrypted && (
          <span title="Encrypted at rest via Windows DPAPI" style={{ color: "#10b981", display: "flex" }}>
            <Lock size={12} />
          </span>
        )}
      </div>

      <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "1fr 1.15fr", gap: 8 }}>
        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
          {filtered.length === 0 ? (
            <div style={{ fontSize: 12, color: "var(--muted)", padding: 14 }}>
              No clipboard items yet. Password managers are automatically ignored.
            </div>
          ) : (
            filtered.map((item) => (
              <div
                key={item.id}
                onClick={() => setSelectedId(item.id)}
                className="card card-interactive"
                style={{
                  padding: "7px 9px",
                  borderColor: selected?.id === item.id ? "var(--accent-border)" : undefined,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "var(--muted)" }}>
                  <span style={{ textTransform: "uppercase" }}>{item.kind}</span>
                  <span>{item.pinned ? "Pinned" : new Date(item.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                </div>
                <div
                  style={{
                    fontSize: 11.5,
                    marginTop: 2,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {item.preview}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8, overflow: "hidden" }}>
          {selected ? (
            <>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 11, color: "var(--muted)" }}>
                  {new Date(selected.createdAt).toLocaleString()}
                </span>
                <div style={{ display: "flex", gap: 4 }}>
                  <button
                    type="button"
                    className="pill-btn active"
                    onClick={async () => {
                      await window.island.clipboardCopyItem(selected.id);
                      setCopiedId(selected.id);
                      setTimeout(() => setCopiedId(null), 1200);
                    }}
                  >
                    <Copy size={11} /> {copiedId === selected.id ? "Copied" : "Copy"}
                  </button>
                  <button
                    type="button"
                    className="btn-icon"
                    style={{ width: 26, height: 26, color: selected.pinned ? "var(--accent)" : undefined }}
                    onClick={() => window.island.clipboardTogglePin(selected.id)}
                  >
                    <Pin size={12} />
                  </button>
                  <button
                    type="button"
                    className="btn-icon"
                    style={{ width: 26, height: 26 }}
                    onClick={() => window.island.clipboardDelete(selected.id)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>

              <div style={{ flex: 1, overflowY: "auto", fontSize: 12, lineHeight: 1.45, userSelect: "text" }}>
                {selected.kind === "image" && selected.imageBase64 ? (
                  <img
                    src={`data:image/png;base64,${selected.imageBase64}`}
                    alt="Clipboard preview"
                    style={{ maxWidth: "100%", borderRadius: 8 }}
                  />
                ) : selected.kind === "files" && selected.files ? (
                  <ul style={{ paddingLeft: 16 }}>
                    {selected.files.map((f: string) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                ) : (
                  <pre style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontFamily: "inherit" }}>
                    {selected.text || selected.preview}
                  </pre>
                )}
              </div>
            </>
          ) : (
            <div style={{ margin: "auto", color: "var(--muted)", fontSize: 12 }}>
              Select an item to preview
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ClipboardModule;
