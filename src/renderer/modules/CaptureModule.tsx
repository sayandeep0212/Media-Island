import React, { useEffect, useRef, useState } from "react";
import {
  Camera,
  Crop,
  FolderOpen,
  Mic,
  Monitor,
  Square,
  Video,
  Volume2,
} from "lucide-react";

export const CaptureModule: React.FC = () => {
  const [recent, setRecent] = useState<any[]>([]);
  const [statusText, setStatusText] = useState("");
  const [sysAudio, setSysAudio] = useState(true);
  const [micAudio, setMicAudio] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [busy, setBusy] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<number | null>(null);

  const loadRecent = async () => {
    try {
      const list = await window.island.captureRecent();
      setRecent(list || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadRecent();
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      cleanupRef.current?.();
    };
  }, []);

  const runScreenshot = async (mode: "fullscreen" | "area") => {
    if (busy || recording) return;
    setBusy(true);
    setStatusText(mode === "area" ? "Select area on screen..." : "Capturing screen...");
    try {
      const item = await window.island.captureTakeScreenshot(mode);
      if (item) {
        setStatusText("Saved to Pictures > Screenshots and copied, ready to paste.");
        await loadRecent();
      } else {
        setStatusText("Screenshot cancelled.");
      }
    } catch (err: any) {
      setStatusText(err?.message || "Screenshot failed");
    } finally {
      setBusy(false);
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(false);
  };

  const startRecording = async (mode: "fullscreen" | "area") => {
    if (recording || busy) return;
    setStatusText("");
    let area: Awaited<ReturnType<typeof window.island.capturePickArea>> = null;
    if (mode === "area") {
      area = await window.island.capturePickArea();
      if (!area) {
        setStatusText("Area selection cancelled.");
        return;
      }
    }

    try {
      const sources = await window.island.captureGetSources();
      const screens = sources.filter((s) => s.id.startsWith("screen:"));
      const picked =
        (area && screens.find((s) => s.displayId === String(area!.displayId))) ||
        screens[0] ||
        sources[0];
      if (!picked) {
        setStatusText("No screen capture source available.");
        return;
      }

      const desktopConstraints: any = {
        audio: sysAudio
          ? {
              mandatory: {
                chromeMediaSource: "desktop",
                chromeMediaSourceId: picked.id,
              },
            }
          : false,
        video: {
          mandatory: {
            chromeMediaSource: "desktop",
            chromeMediaSourceId: picked.id,
            maxFrameRate: 30,
          },
        },
      };

      const desktopStream = await navigator.mediaDevices.getUserMedia(desktopConstraints);
      let micStream: MediaStream | null = null;
      if (micAudio) {
        try {
          micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        } catch {
          micStream = null;
        }
      }

      let finalVideoTrack = desktopStream.getVideoTracks()[0];
      let canvasStopper: (() => void) | null = null;
      let targetW = finalVideoTrack.getSettings().width || 1920;
      let targetH = finalVideoTrack.getSettings().height || 1080;

      // If area mode, crop frames through an offscreen canvas
      if (area) {
        const videoEl = document.createElement("video");
        videoEl.srcObject = new MediaStream([finalVideoTrack]);
        videoEl.muted = true;
        await videoEl.play();

        const vw = videoEl.videoWidth || targetW;
        const vh = videoEl.videoHeight || targetH;
        const sx = vw / area.displayBounds.width;
        const sy = vh / area.displayBounds.height;
        const cropX = Math.max(0, Math.round(area.x * sx));
        const cropY = Math.max(0, Math.round(area.y * sy));
        const cropW = Math.max(64, Math.round(area.width * sx));
        const cropH = Math.max(64, Math.round(area.height * sy));
        targetW = cropW;
        targetH = cropH;

        const canvas = document.createElement("canvas");
        canvas.width = cropW;
        canvas.height = cropH;
        const ctx = canvas.getContext("2d")!;
        let active = true;
        const drawLoop = () => {
          if (!active) return;
          ctx.drawImage(videoEl, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
          requestAnimationFrame(drawLoop);
        };
        drawLoop();
        const canvasStream = canvas.captureStream(30);
        finalVideoTrack = canvasStream.getVideoTracks()[0];
        canvasStopper = () => {
          active = false;
          videoEl.pause();
          videoEl.srcObject = null;
          finalVideoTrack.stop();
        };
      }

      // Mix audio tracks if present
      const outTracks: MediaStreamTrack[] = [finalVideoTrack];
      let audioCtx: AudioContext | null = null;
      const sysTracks = desktopStream.getAudioTracks();
      const micTracks = micStream ? micStream.getAudioTracks() : [];
      if (sysTracks.length > 0 && micTracks.length > 0) {
        audioCtx = new AudioContext();
        const dest = audioCtx.createMediaStreamDestination();
        audioCtx.createMediaStreamSource(new MediaStream(sysTracks)).connect(dest);
        audioCtx.createMediaStreamSource(new MediaStream(micTracks)).connect(dest);
        outTracks.push(...dest.stream.getAudioTracks());
      } else if (sysTracks.length > 0) {
        outTracks.push(...sysTracks);
      } else if (micTracks.length > 0) {
        outTracks.push(...micTracks);
      }

      const mixed = new MediaStream(outTracks);
      const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")
        ? "video/webm;codecs=vp9,opus"
        : "video/webm";
      const rec = new MediaRecorder(mixed, { mimeType, videoBitsPerSecond: 4_000_000 });
      const chunks: Blob[] = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      cleanupRef.current = () => {
        canvasStopper?.();
        desktopStream.getTracks().forEach((t) => t.stop());
        micStream?.getTracks().forEach((t) => t.stop());
        audioCtx?.close().catch(() => {});
      };

      rec.onstop = async () => {
        cleanupRef.current?.();
        cleanupRef.current = null;
        const blob = new Blob(chunks, { type: "video/webm" });
        const buf = new Uint8Array(await blob.arrayBuffer());
        await window.island.captureSaveRecording({
          bytes: buf,
          width: targetW,
          height: targetH,
        });
        setStatusText("Recording saved to Videos > Recordings.");
        setRecSeconds(0);
        await loadRecent();
      };

      recorderRef.current = rec;
      rec.start(400);
      setRecording(true);
      setRecSeconds(0);
      timerRef.current = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
      setStatusText("Recording in progress...");
    } catch (err: any) {
      cleanupRef.current?.();
      cleanupRef.current = null;
      setRecording(false);
      setStatusText(err?.message || "Could not start screen recording");
    }
  };

  const fmtRec = `${String(Math.floor(recSeconds / 60)).padStart(2, "0")}:${String(
    recSeconds % 60
  ).padStart(2, "0")}`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, height: "100%" }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {/* SCREENSHOT CARD */}
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10, padding: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13.5, fontWeight: 700 }}>
              <Camera size={15} /> Screenshot
            </span>
            <button
              type="button"
              className="btn-icon"
              style={{ width: 26, height: 26 }}
              title="Open Screenshots folder"
              onClick={() => window.island.captureOpenFolder("screenshots")}
            >
              <FolderOpen size={13} />
            </button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <button
              type="button"
              className="card card-interactive"
              disabled={busy || recording}
              onClick={() => runScreenshot("fullscreen")}
              style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: "14px 8px" }}
            >
              <Monitor size={17} />
              <span style={{ fontSize: 12, fontWeight: 600 }}>Full screen</span>
            </button>

            <button
              type="button"
              className="card card-interactive"
              disabled={busy || recording}
              onClick={() => runScreenshot("area")}
              style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: "14px 8px" }}
            >
              <Crop size={17} />
              <span style={{ fontSize: 12, fontWeight: 600 }}>Area</span>
            </button>
          </div>

          <div style={{ fontSize: 11, color: "var(--muted)", lineHeight: 1.35 }}>
            {statusText || "Saved to Pictures > Screenshots and copied, ready to paste."}
          </div>
        </div>

        {/* SCREEN RECORDING CARD */}
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10, padding: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13.5, fontWeight: 700 }}>
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: 99,
                  border: "2px solid #ef4444",
                  background: recording ? "#ef4444" : "transparent",
                }}
              />
              Screen recording
            </span>
            <button
              type="button"
              className="btn-icon"
              style={{ width: 26, height: 26 }}
              title="Open Recordings folder"
              onClick={() => window.island.captureOpenFolder("recordings")}
            >
              <FolderOpen size={13} />
            </button>
          </div>

          {recording ? (
            <button
              type="button"
              className="pill-btn"
              onClick={stopRecording}
              style={{
                justifyContent: "center",
                padding: "16px 10px",
                borderRadius: 12,
                background: "rgba(239, 68, 68, 0.22)",
                borderColor: "#ef4444",
                color: "#fca5a5",
                fontWeight: 700,
                fontSize: 13,
              }}
            >
              <Square size={14} fill="#ef4444" /> Stop Recording ({fmtRec})
            </button>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <button
                type="button"
                className="card card-interactive"
                disabled={busy}
                onClick={() => startRecording("fullscreen")}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 6,
                  padding: "14px 8px",
                  background: "rgba(185, 28, 28, 0.18)",
                  borderColor: "rgba(248, 113, 113, 0.25)",
                  color: "#fca5a5",
                }}
              >
                <Monitor size={17} />
                <span style={{ fontSize: 12, fontWeight: 600 }}>Full screen</span>
              </button>

              <button
                type="button"
                className="card card-interactive"
                disabled={busy}
                onClick={() => startRecording("area")}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 6,
                  padding: "14px 8px",
                  background: "rgba(185, 28, 28, 0.18)",
                  borderColor: "rgba(248, 113, 113, 0.25)",
                  color: "#fca5a5",
                }}
              >
                <Crop size={17} />
                <span style={{ fontSize: 12, fontWeight: 600 }}>Area</span>
              </button>
            </div>
          )}

          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <button
              type="button"
              className="pill-btn"
              onClick={() => setSysAudio((v) => !v)}
              disabled={recording}
              style={
                sysAudio
                  ? { background: "#f8fafc", color: "#0f172a", borderColor: "#f8fafc", fontWeight: 600 }
                  : undefined
              }
            >
              <Volume2 size={12} /> System sound
            </button>
            <button
              type="button"
              className="pill-btn"
              onClick={() => setMicAudio((v) => !v)}
              disabled={recording}
              style={
                micAudio
                  ? { background: "#f8fafc", color: "#0f172a", borderColor: "#f8fafc", fontWeight: 600 }
                  : undefined
              }
            >
              <Mic size={12} /> Microphone
            </button>
          </div>
        </div>
      </div>

      {/* RECENT CAPTURES */}
      {recent.length > 0 && (
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", gap: 8, alignItems: "center" }}>
          {recent.slice(0, 6).map((item) => (
            <div
              key={item.id}
              className="card card-interactive"
              onClick={() => window.island.openPath(item.filePath)}
              style={{
                padding: 6,
                display: "flex",
                alignItems: "center",
                gap: 8,
                minWidth: 165,
                flexShrink: 0,
              }}
            >
              {item.previewDataUrl ? (
                <img
                  src={item.previewDataUrl}
                  alt={item.fileName}
                  style={{ width: 42, height: 28, objectFit: "cover", borderRadius: 6 }}
                />
              ) : (
                <div
                  style={{
                    width: 42,
                    height: 28,
                    borderRadius: 6,
                    background: "rgba(239,68,68,0.18)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Video size={14} color="#fca5a5" />
                </div>
              )}
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 11, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 105 }}>
                  {item.fileName}
                </div>
                <div style={{ fontSize: 9.5, color: "var(--muted)" }}>
                  {item.width}×{item.height}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default CaptureModule;
