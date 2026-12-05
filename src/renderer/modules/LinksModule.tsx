import React, { useEffect, useState } from "react";
import { Bookmark, ExternalLink, Plus, Search, Trash2 } from "lucide-react";

export const LinksModule: React.FC = () => {
  const [snap, setSnap] = useState<any>({ engines: [], activeEngineId: "google", savedLinks: [] });
  const [query, setQuery] = useState("");
  const [clipUrls, setClipUrls] = useState<string[]>([]);
  const [addingLink, setAddingLink] = useState(false);
  const [linkTitle, setLinkTitle] = useState("");
  const [linkUrl, setLinkUrl] = useState("");

  useEffect(() => {
    window.island.linksGet().then(setSnap);
    window.island.clipboardGet().then((c) => {
      const urls = (c?.items || [])
        .filter((i: any) => i.kind === "link" && i.text)
        .slice(0, 4)
        .map((i: any) => i.text);
      setClipUrls(urls);
    });
    return window.island.on("links:changed", setSnap);
  }, []);

  const activeEngine =
    snap.engines.find((e: any) => e.id === snap.activeEngineId) ?? snap.engines[0];

  const runSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q || !activeEngine) return;
    if (/^https?:\/\//i.test(q)) {
      window.island.openExternal(q);
    } else {
      window.island.openExternal(activeEngine.urlTemplate.replace("{q}", encodeURIComponent(q)));
    }
    setQuery("");
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <form onSubmit={runSearch} style={{ display: "flex", gap: 6 }}>
        <div style={{ position: "relative", flex: 1 }}>
          <Search size={13} style={{ position: "absolute", left: 10, top: 9, color: "var(--muted)" }} />
          <input
            className="text-input"
            style={{ width: "100%", paddingLeft: 30 }}
            placeholder={`Search ${activeEngine?.name || "Web"} or paste URL...`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button type="submit" className="pill-btn active">
          Go
        </button>
      </form>

      <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
        {snap.engines.map((eng: any) => (
          <button
            key={eng.id}
            type="button"
            className={`pill-btn ${snap.activeEngineId === eng.id ? "active" : ""}`}
            onClick={() => window.island.linksSetEngine(eng.id)}
          >
            {eng.name}
          </button>
        ))}
        <button type="button" className="pill-btn" onClick={() => setAddingLink((v) => !v)}>
          <Plus size={11} /> Save URL
        </button>
      </div>

      {addingLink && (
        <div className="card" style={{ display: "flex", gap: 6 }}>
          <input
            className="text-input"
            style={{ flex: 0.7 }}
            placeholder="Label"
            value={linkTitle}
            onChange={(e) => setLinkTitle(e.target.value)}
          />
          <input
            className="text-input"
            style={{ flex: 1 }}
            placeholder="https://..."
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
          />
          <button
            type="button"
            className="pill-btn active"
            onClick={() => {
              window.island.linksAddSaved(linkUrl, linkTitle);
              setLinkUrl("");
              setLinkTitle("");
              setAddingLink(false);
            }}
          >
            Save
          </button>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <div className="card">
          <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 6 }}>
            From Clipboard
          </div>
          {clipUrls.length === 0 ? (
            <div style={{ fontSize: 11.5, color: "var(--muted)" }}>Copy any URL to see it here</div>
          ) : (
            clipUrls.map((u) => (
              <div
                key={u}
                onClick={() => window.island.openExternal(u)}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  fontSize: 11.5,
                  padding: "4px 0",
                  cursor: "pointer",
                  color: "var(--accent)",
                }}
              >
                <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {u}
                </span>
                <ExternalLink size={11} />
              </div>
            ))
          )}
        </div>

        <div className="card">
          <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 6 }}>
            <Bookmark size={11} style={{ marginRight: 4, verticalAlign: "middle" }} />
            Saved Bookmarks
          </div>
          {snap.savedLinks.length === 0 ? (
            <div style={{ fontSize: 11.5, color: "var(--muted)" }}>No saved links yet</div>
          ) : (
            snap.savedLinks.map((l: any) => (
              <div
                key={l.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  fontSize: 11.5,
                  padding: "3px 0",
                }}
              >
                <span
                  onClick={() => window.island.openExternal(l.url)}
                  style={{ cursor: "pointer", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
                >
                  {l.title}
                </span>
                <button
                  type="button"
                  className="btn-icon"
                  style={{ width: 22, height: 22 }}
                  onClick={() => window.island.linksRemoveSaved(l.id)}
                >
                  <Trash2 size={11} />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default LinksModule;
