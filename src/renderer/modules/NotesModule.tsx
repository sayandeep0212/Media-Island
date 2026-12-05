import React, { useEffect, useMemo, useState } from "react";
import { Pin, Plus, Search, Trash2 } from "lucide-react";

export const NotesModule: React.FC = () => {
  const [notes, setNotes] = useState<any[]>([]);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");

  useEffect(() => {
    window.island.notesList().then((list) => {
      setNotes(list);
      if (list[0]) setSelectedId(list[0].id);
    });
    return window.island.on("notes:changed", setNotes);
  }, []);

  const selected = useMemo(
    () => notes.find((n) => n.id === selectedId) ?? null,
    [notes, selectedId]
  );

  useEffect(() => {
    setTitle(selected?.title ?? "");
    setBody(selected?.body ?? "");
  }, [selected?.id]);

  // Debounced autosave
  useEffect(() => {
    if (!selected) return;
    if (title === selected.title && body === selected.body) return;
    const t = window.setTimeout(() => {
      window.island.notesUpdate(selected.id, { title, body });
    }, 350);
    return () => window.clearTimeout(t);
  }, [title, body, selected]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) =>
        (n.title || "").toLowerCase().includes(q) || (n.body || "").toLowerCase().includes(q)
    );
  }, [notes, query]);

  const createNew = async () => {
    const note = await window.island.notesCreate("Untitled Note", "");
    setSelectedId(note.id);
  };

  return (
    <div style={{ display: "grid", gridTemplateColumns: "185px 1fr", gap: 10, height: "100%" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, minHeight: 0 }}>
        <div style={{ display: "flex", gap: 5 }}>
          <div style={{ position: "relative", flex: 1 }}>
            <Search size={12} style={{ position: "absolute", left: 8, top: 8, color: "var(--muted)" }} />
            <input
              className="text-input"
              style={{ width: "100%", paddingLeft: 24, fontSize: 11 }}
              placeholder="Search notes..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn-icon"
            style={{ width: 29, height: 29, color: "var(--accent)" }}
            title="New note"
            onClick={createNew}
          >
            <Plus size={14} />
          </button>
        </div>

        <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
          {filtered.map((n) => (
            <div
              key={n.id}
              onClick={() => setSelectedId(n.id)}
              className="card card-interactive"
              style={{
                padding: "7px 9px",
                borderColor: selected?.id === n.id ? "var(--accent-border)" : undefined,
              }}
            >
              <div style={{ fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {n.title || "Untitled Note"}
              </div>
              <div style={{ fontSize: 10.5, color: "var(--muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {n.body || "Empty note"}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8, minHeight: 0 }}>
        {selected ? (
          <>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input
                className="text-input"
                style={{ flex: 1, fontWeight: 600, fontSize: 13 }}
                value={title}
                placeholder="Note title..."
                onChange={(e) => setTitle(e.target.value)}
              />
              <button
                type="button"
                className="btn-icon"
                style={{ width: 28, height: 28, color: selected.pinned ? "var(--accent)" : undefined }}
                onClick={() => window.island.notesUpdate(selected.id, { pinned: !selected.pinned })}
              >
                <Pin size={13} />
              </button>
              <button
                type="button"
                className="btn-icon"
                style={{ width: 28, height: 28 }}
                onClick={async () => {
                  const rest = await window.island.notesDelete(selected.id);
                  setSelectedId(rest[0]?.id ?? null);
                }}
              >
                <Trash2 size={13} />
              </button>
            </div>
            <textarea
              className="text-input"
              style={{ flex: 1, resize: "none", fontSize: 12.5, lineHeight: 1.5 }}
              placeholder="Write in markdown or plain text..."
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </>
        ) : (
          <div style={{ margin: "auto", textAlign: "center", display: "flex", flexDirection: "column", gap: 10, alignItems: "center" }}>
            <div style={{ fontSize: 13, color: "var(--muted)" }}>Create a note to start writing</div>
            <button type="button" className="pill-btn active" onClick={createNew}>
              <Plus size={13} /> New Note
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default NotesModule;
