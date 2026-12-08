import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Crop,
  FileText,
  FolderOpen,
  Layers,
  PencilLine,
  RotateCw,
  Scissors,
  Trash2,
} from "lucide-react";

interface EditPageSpec {
  index: number;
  rotateDeg: number;
  kept: boolean;
}

export const ConverterModule: React.FC = () => {
  const [engine, setEngine] = useState("Offline Engine");
  const [recent, setRecent] = useState<any[]>([]);
  const [busyMsg, setBusyMsg] = useState("");
  const [errMsg, setErrMsg] = useState("");

  // Inline Edit PDF state
  const [editPdfInfo, setEditPdfInfo] = useState<{
    filePath: string;
    fileName: string;
    pageCount: number;
  } | null>(null);
  const [pages, setPages] = useState<EditPageSpec[]>([]);
  const [watermarkText, setWatermarkText] = useState("");
  const [mergeExtraPaths, setMergeExtraPaths] = useState<string[]>([]);

  const loadStatus = async () => {
    try {
      const st = await window.island.converterStatus();
      setEngine(st.engine);
      setRecent(st.recent || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const handleWordToPdf = async (paths?: string[]) => {
    setErrMsg("");
    const chosen = paths && paths.length > 0 ? paths : await window.island.pickFiles(true);
    if (!chosen.length) return;
    setBusyMsg("Converting to PDF...");
    try {
      for (const p of chosen) {
        await window.island.converterToPdf(p);
      }
      await loadStatus();
    } catch (err: any) {
      setErrMsg(err?.message || "Word to PDF conversion failed");
    } finally {
      setBusyMsg("");
    }
  };

  const handlePdfToWord = async (paths?: string[]) => {
    setErrMsg("");
    const chosen = paths && paths.length > 0 ? paths : await window.island.pickFiles(true);
    if (!chosen.length) return;
    setBusyMsg("Converting PDF to Word...");
    try {
      for (const p of chosen) {
        await window.island.converterPdfToWord(p);
      }
      await loadStatus();
    } catch (err: any) {
      setErrMsg(err?.message || "PDF to Word conversion failed");
    } finally {
      setBusyMsg("");
    }
  };

  const openPdfEditor = async (filePath?: string) => {
    setErrMsg("");
    let target = filePath;
    if (!target) {
      const picked = await window.island.pickFiles(false);
      target = picked[0];
    }
    if (!target) return;
    setBusyMsg("Inspecting PDF...");
    try {
      const info = await window.island.converterInspectPdf(target);
      setEditPdfInfo(info);
      setPages(
        Array.from({ length: info.pageCount }, (_, idx) => ({
          index: idx,
          rotateDeg: 0,
          kept: true,
        }))
      );
      setWatermarkText("");
      setMergeExtraPaths([]);
    } catch (err: any) {
      setErrMsg(err?.message || "Failed to read PDF");
    } finally {
      setBusyMsg("");
    }
  };

  const applyPdfEdit = async (operation: "transform" | "merge" | "split") => {
    if (!editPdfInfo) return;
    setErrMsg("");
    setBusyMsg(
      operation === "merge"
        ? "Merging PDFs..."
        : operation === "split"
        ? "Splitting PDF..."
        : "Saving edited PDF..."
    );
    try {
      await window.island.converterEditPdf({
        operation,
        filePath: editPdfInfo.filePath,
        extraPaths: mergeExtraPaths,
        pages: pages.filter((p) => p.kept).map((p) => ({ index: p.index, rotateDeg: p.rotateDeg })),
        watermarkText,
      });
      await loadStatus();
      setEditPdfInfo(null);
    } catch (err: any) {
      setErrMsg(err?.message || "PDF edit failed");
    } finally {
      setBusyMsg("");
    }
  };

  const extractDropPaths = (e: React.DragEvent): string[] => {
    const out: string[] = [];
    for (let i = 0; i < e.dataTransfer.files.length; i++) {
      const f = e.dataTransfer.files[i] as any;
      if (f?.path) out.push(f.path);
    }
    return out;
  };

  if (editPdfInfo) {
    const keptCount = pages.filter((p) => p.kept).length;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 9, height: "100%" }}>
        <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700 }}>{editPdfInfo.fileName}</div>
            <div style={{ fontSize: 11, color: "var(--muted)" }}>
              {keptCount} of {editPdfInfo.pageCount} pages selected · Rotate, reorder, delete, merge or split
            </div>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" className="pill-btn" onClick={() => setEditPdfInfo(null)}>
              Back
            </button>
          </div>
        </div>

        <div
          className="card"
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            display: "grid",
            gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
            gap: 6,
            alignContent: "start",
          }}
        >
          {pages.map((pg, pos) => (
            <div
              key={`${pg.index}_${pos}`}
              className="card"
              style={{
                padding: "7px 8px",
                opacity: pg.kept ? 1 : 0.42,
                borderColor: pg.kept ? "rgba(255,255,255,0.14)" : "rgba(244,63,94,0.35)",
                display: "flex",
                flexDirection: "column",
                gap: 5,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11 }}>
                <strong>Page {pg.index + 1}</strong>
                {pg.rotateDeg !== 0 && (
                  <span style={{ color: "var(--accent)", fontSize: 10 }}>{pg.rotateDeg}°</span>
                )}
              </div>
              <div style={{ display: "flex", gap: 4 }}>
                <button
                  type="button"
                  className="btn-icon"
                  style={{ width: 24, height: 24 }}
                  title="Rotate 90°"
                  onClick={() =>
                    setPages((prev) =>
                      prev.map((item, i) =>
                        i === pos ? { ...item, rotateDeg: (item.rotateDeg + 90) % 360 } : item
                      )
                    )
                  }
                >
                  <RotateCw size={11} />
                </button>
                <button
                  type="button"
                  className="btn-icon"
                  style={{ width: 24, height: 24 }}
                  title="Move Left"
                  disabled={pos === 0}
                  onClick={() =>
                    setPages((prev) => {
                      const next = [...prev];
                      [next[pos - 1], next[pos]] = [next[pos], next[pos - 1]];
                      return next;
                    })
                  }
                >
                  ←
                </button>
                <button
                  type="button"
                  className="btn-icon"
                  style={{ width: 24, height: 24 }}
                  title="Move Right"
                  disabled={pos === pages.length - 1}
                  onClick={() =>
                    setPages((prev) => {
                      const next = [...prev];
                      [next[pos + 1], next[pos]] = [next[pos], next[pos + 1]];
                      return next;
                    })
                  }
                >
                  →
                </button>
                <button
                  type="button"
                  className="btn-icon"
                  style={{ width: 24, height: 24, color: pg.kept ? "#fb7185" : "#34d399" }}
                  title={pg.kept ? "Delete page" : "Restore page"}
                  onClick={() =>
                    setPages((prev) =>
                      prev.map((item, i) => (i === pos ? { ...item, kept: !item.kept } : item))
                    )
                  }
                >
                  <Trash2 size={11} />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="card" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <input
            className="text-input"
            style={{ flex: 1, minWidth: 140 }}
            placeholder="Optional header/watermark text..."
            value={watermarkText}
            onChange={(e) => setWatermarkText(e.target.value)}
          />
          <button
            type="button"
            className="pill-btn"
            onClick={async () => {
              const more = await window.island.pickFiles(true);
              const pdfs = more.filter((p) => p.toLowerCase().endsWith(".pdf"));
              if (pdfs.length) setMergeExtraPaths((prev) => [...prev, ...pdfs]);
            }}
          >
            <Layers size={12} /> +Merge ({mergeExtraPaths.length})
          </button>
          {mergeExtraPaths.length > 0 && (
            <button type="button" className="pill-btn active" onClick={() => applyPdfEdit("merge")}>
              Merge PDFs
            </button>
          )}
          <button type="button" className="pill-btn" onClick={() => applyPdfEdit("split")}>
            <Scissors size={12} /> Split All
          </button>
          <button
            type="button"
            className="pill-btn active"
            disabled={keptCount === 0}
            onClick={() => applyPdfEdit("transform")}
          >
            <CheckCircle2 size={12} /> Save Edited PDF
          </button>
        </div>
        {errMsg && <div style={{ fontSize: 11, color: "#fb7185" }}>{errMsg}</div>}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, height: "100%" }}>
      {/* TOP 3 ACTION CARDS (Word->PDF, PDF->Word, Edit PDF) */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 9 }}>
        <div
          className="card card-interactive"
          style={{ textAlign: "center", padding: "14px 10px", display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}
          onClick={() => handleWordToPdf()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleWordToPdf(extractDropPaths(e));
          }}
        >
          <FileText size={20} color="#cbd5e1" />
          <div style={{ fontSize: 13.5, fontWeight: 700 }}>Word → PDF</div>
          <div style={{ fontSize: 10.5, color: "var(--muted)", lineHeight: 1.35 }}>
            Drop .docx, .doc, .odt, .rtf, .txt, images, Excel or PowerPoint
          </div>
        </div>

        <div
          className="card card-interactive"
          style={{ textAlign: "center", padding: "14px 10px", display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}
          onClick={() => handlePdfToWord()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handlePdfToWord(extractDropPaths(e));
          }}
        >
          <PencilLine size={20} color="#cbd5e1" />
          <div style={{ fontSize: 13.5, fontWeight: 700 }}>PDF → Word</div>
          <div style={{ fontSize: 10.5, color: "var(--muted)", lineHeight: 1.35 }}>
            Drop a PDF to get an editable .docx
          </div>
        </div>

        <div
          className="card card-interactive"
          style={{ textAlign: "center", padding: "14px 10px", display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}
          onClick={() => openPdfEditor()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const first = extractDropPaths(e)[0];
            if (first) openPdfEditor(first);
          }}
        >
          <Crop size={20} color="#cbd5e1" />
          <div style={{ fontSize: 13.5, fontWeight: 700 }}>Edit PDF</div>
          <div style={{ fontSize: 10.5, color: "var(--muted)", lineHeight: 1.35 }}>
            Reorder, rotate, delete, merge, split, add text
          </div>
        </div>
      </div>

      {/* STATUS LINE */}
      <div style={{ fontSize: 11, color: "var(--muted)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span>
          {busyMsg
            ? busyMsg
            : `Converting with ${engine} · files stay on this PC · results go next to the original`}
        </span>
        {errMsg && <span style={{ color: "#fb7185" }}>{errMsg}</span>}
      </div>

      {/* RECENT LIST */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 10.5, color: "var(--muted)", letterSpacing: 0.6 }}>
        <span>RECENT</span>
        <button
          type="button"
          className="pill-btn"
          style={{ padding: "2px 9px", fontSize: 10.5 }}
          onClick={() => window.island.converterClear().then(setRecent)}
        >
          Clear
        </button>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
        {recent.length === 0 ? (
          <div style={{ fontSize: 11.5, color: "var(--muted)", paddingTop: 6 }}>
            Converted and edited files show up here. Drag them anywhere.
          </div>
        ) : (
          recent.map((item) => (
            <div
              key={item.id}
              draggable
              onDragStart={(e) => {
                e.preventDefault();
                window.island.startDrag(item.outputPath);
              }}
              className="card card-interactive"
              style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "7px 10px" }}
              onClick={() => window.island.openPath(item.outputPath)}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {item.outputName}
                </div>
                <div style={{ fontSize: 10, color: "var(--muted)" }}>
                  From {item.sourceName} · {item.engine} · {Math.max(1, Math.round((item.sizeBytes || 0) / 1024))} KB
                </div>
              </div>
              <button
                type="button"
                className="btn-icon"
                style={{ width: 26, height: 26 }}
                title="Open file"
                onClick={(ev) => {
                  ev.stopPropagation();
                  window.island.openPath(item.outputPath);
                }}
              >
                <FolderOpen size={12} />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default ConverterModule;
