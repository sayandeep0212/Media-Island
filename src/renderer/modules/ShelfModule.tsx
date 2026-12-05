import React, { useEffect, useState } from "react";
import { File, FolderPlus, Plus, Trash2 } from "lucide-react";

function fmtSize(bytes: number): string {
  if (bytes > 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  if (bytes > 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export const ShelfModule: React.FC = () => {
  const [shelves, setShelves] = useState<any[]>([]);
  const [activeId, setActiveId] = useState("desk");
  const [newName, setNewName] = useState("");
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    window.island.shelfList().then((list) => {
      setShelves(list);
      if (list[0]) setActiveId(list[0].id);
    });
    return window.island.on("shelf:changed", setShelves);
  }, []);

  const current = shelves.find((s) => s.id === activeId) ?? shelves[0];

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (!current) return;
    const files = Array.from(e.dataTransfer.files)
      .map((f: any) => f.path)
      .filter(Boolean);
    if (files.length > 0) {
      window.island.shelfAddFiles(current.id, files);
    }
  };

  return (
    <div
      style={{ display: "flex", flexDirection: "column", gap: 8, height: "100%" }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        {shelves.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`pill-btn ${current?.id === s.id ? "active" : ""}`}
            onClick={() => setActiveId(s.id)}
          >
            {s.name} ({s.items?.length || 0})
          </button>
        ))}

        {adding ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newName.trim()) return;
              const created = await window.island.shelfCreate(newName, "reference");
              setActiveId(created.id);
              setNewName("");
              setAdding(false);
            }}
            style={{ display: "flex", gap: 4 }}
          >
            <input
              className="text-input"
              style={{ width: 100, fontSize: 11, padding: "3px 7px" }}
              placeholder="Shelf name..."
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              autoFocus
            />
            <button type="submit" className="pill-btn active">
              Add
            </button>
          </form>
        ) : (
          <button type="button" className="pill-btn" onClick={() => setAdding(true)}>
            <FolderPlus size={11} /> New Shelf
          </button>
        )}

        <div style={{ flex: 1 }} />

        {current && (
          <>
            <button
              type="button"
              className="pill-btn"
              onClick={() =>
                window.island.shelfSetMode(
                  current.id,
                  current.mode === "copy" ? "reference" : "copy"
                )
              }
            >
              Mode: {current.mode === "copy" ? "Copies" : "Refs"}
            </button>
            <button
              type="button"
              className="pill-btn active"
              onClick={async () => {
                const picked = await window.island.pickFiles(true);
                if (picked.length) window.island.shelfAddFiles(current.id, picked);
              }}
            >
              <Plus size={11} /> Choose Files
            </button>
            {current.items?.length > 0 && (
              <button
                type="button"
                className="pill-btn"
                onClick={() => window.island.shelfClear(current.id)}
              >
                Clear
              </button>
            )}
          </>
        )}
      </div>

      <div
        className="card"
        style={{
          flex: 1,
          overflowY: "auto",
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
          gap: 8,
          alignContent: "start",
        }}
      >
        {!current || current.items.length === 0 ? (
          <div
            style={{
              gridColumn: "1 / -1",
              textAlign: "center",
              padding: 40,
              color: "var(--muted)",
              fontSize: 12,
              border: "1px dashed rgba(255,255,255,0.14)",
              borderRadius: 12,
            }}
          >
            Drop files here or click Choose Files. Drag stored cards right back out into any app!
          </div>
        ) : (
          current.items.map((item: any) => (
            <div
              key={item.id}
              draggable
              onDragStart={(e) => {
                e.preventDefault();
                window.island.startDrag(item.storedPath);
              }}
              className="card card-interactive"
              style={{
                padding: 8,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 6,
                cursor: "grab",
              }}
              title="Drag out to another app"
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                <File size={14} color="var(--accent)" />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {item.name}
                  </div>
                  <div style={{ fontSize: 10, color: "var(--muted)" }}>{fmtSize(item.sizeBytes)}</div>
                </div>
              </div>
              <button
                type="button"
                className="btn-icon"
                style={{ width: 22, height: 22 }}
                onClick={() => window.island.shelfRemoveItem(current.id, item.id)}
              >
                <Trash2 size={11} />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default ShelfModule;
