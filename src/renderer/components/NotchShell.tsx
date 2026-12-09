import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
  Battery,
  BatteryCharging,
  Bluetooth,
  ChevronLeft,
  ChevronRight,
  LocateFixed,
  Palette,
  Pin,
  PinOff,
  Plus,
  Settings,
  X,
} from "lucide-react";
import { MODULE_MANIFESTS } from "@shared/modules";
import type { ModuleId } from "@shared/protocol";
import type { MediaSnapshot, SystemStatus } from "../types";
import { ModuleIcon } from "./ModuleIcon";
import { getStickersList, StickerBadge } from "./StickerBadge";
import { WeatherVisual } from "./WeatherVisual";
import type { BluetoothDevice } from "../types";

const loadHome = () => import("../modules/HomeModule");
const loadMedia = () => import("../modules/MediaModule");
const loadSystem = () => import("../modules/SystemModule");
const loadNotes = () => import("../modules/NotesModule");
const loadTimers = () => import("../modules/TimersModule");
const loadClipboard = () => import("../modules/ClipboardModule");
const loadShelf = () => import("../modules/ShelfModule");
const loadWeather = () => import("../modules/WeatherModule");
const loadClock = () => import("../modules/ClockModule");
const loadUnits = () => import("../modules/UnitsModule");
const loadLinks = () => import("../modules/LinksModule");
const loadQuickActions = () => import("../modules/QuickActionsModule");
const loadScreenTime = () => import("../modules/ScreenTimeModule");
const loadDrop = () => import("../modules/DropModule");
const loadAiUsage = () => import("../modules/AiUsageModule");
const loadAssistant = () => import("../modules/AssistantModule");
const loadConverter = () => import("../modules/ConverterModule");
const loadCapture = () => import("../modules/CaptureModule");
const loadTeleprompter = () => import("../modules/TeleprompterModule");

const HomeModule = React.lazy(loadHome);
const MediaModule = React.lazy(loadMedia);
const SystemModule = React.lazy(loadSystem);
const NotesModule = React.lazy(loadNotes);
const TimersModule = React.lazy(loadTimers);
const ClipboardModule = React.lazy(loadClipboard);
const ShelfModule = React.lazy(loadShelf);
const WeatherModule = React.lazy(loadWeather);
const ClockModule = React.lazy(loadClock);
const UnitsModule = React.lazy(loadUnits);
const LinksModule = React.lazy(loadLinks);
const QuickActionsModule = React.lazy(loadQuickActions);
const ScreenTimeModule = React.lazy(loadScreenTime);
const DropModule = React.lazy(loadDrop);
const AiUsageModule = React.lazy(loadAiUsage);
const AssistantModule = React.lazy(loadAssistant);
const ConverterModule = React.lazy(loadConverter);
const CaptureModule = React.lazy(loadCapture);
const TeleprompterModule = React.lazy(loadTeleprompter);

class ModuleErrorBoundary extends React.Component<
  { moduleKey: string; children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { moduleKey: string; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || "Render error" };
  }
  componentDidUpdate(prevProps: { moduleKey: string }) {
    if (prevProps.moduleKey !== this.props.moduleKey && this.state.hasError) {
      this.setState({ hasError: false, message: "" });
    }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="card" style={{ color: "var(--muted)", fontSize: 12 }}>
          Module failed to render: {this.state.message}
        </div>
      );
    }
    return this.props.children;
  }
}

const COLLAPSED_WIDTH = 248;
const COMPACT_WIDTH = 344;
const COLLAPSED_HEIGHT = 42;
const EXPANDED_WIDTH = 696;
const EXPANDED_HEIGHT = 432;

const QUICK_ACCENTS = ["#22d3ee", "#a855f7", "#f43f5e", "#10b981", "#f59e0b", "#3b82f6"];

export const NotchShell: React.FC = () => {
  const [expanded, setExpanded] = useState(false);
  const [activeModule, setActiveModule] = useState<ModuleId>("home");
  const [settings, setSettings] = useState<any>(null);
  const [mediaSnap, setMediaSnap] = useState<MediaSnapshot>({
    active: null,
    sessions: [],
    pinnedSessionId: null,
    hasAnySource: false,
    fftActive: false,
  });
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [timersSnap, setTimersSnap] = useState<any>(null);
  const [btDevices, setBtDevices] = useState<BluetoothDevice[]>([]);
  const [headerWeather, setHeaderWeather] = useState<any>(null);
  const [showCustomizeDock, setShowCustomizeDock] = useState(false);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [clockText, setClockText] = useState("");
  const [allStickers, setAllStickers] = useState<Array<{ id: string; name: string; svg: string }>>([]);
  const [randomSticker, setRandomSticker] = useState<{ id: string; angle: number; dx: number; dy: number }>({
    id: "face",
    angle: -2.5,
    dx: 0,
    dy: 0,
  });

  const pickRandomPlacement = (list: Array<{ id: string }>, excludeId?: string) => {
    if (!list.length) return;
    let pick = list[0];
    if (list.length > 1) {
      let tries = 0;
      do {
        pick = list[Math.floor(Math.random() * list.length)];
        tries += 1;
      } while (pick.id === excludeId && tries < 6);
    }
    setRandomSticker({
      id: pick.id,
      angle: Number((Math.random() * 10 - 5).toFixed(1)),
      dx: Number((Math.random() * 2 - 1).toFixed(1)),
      dy: Number((Math.random() * 2 - 1).toFixed(1)),
    });
  };

  const collapseTimerRef = useRef<number | null>(null);
  const draggingRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  useEffect(() => {
    getStickersList().then((list) => {
      setAllStickers(list);
      if (list.length > 0) {
        pickRandomPlacement(list);
      }
    });
    window.island.getSettings().then(setSettings);
    window.island.getMediaSnapshot().then(setMediaSnap);
    window.island.getSystemStatus().then(setSystemStatus);
    window.island.timersGet().then(setTimersSnap);
    const initExtras = window.setTimeout(() => {
      window.island.listBluetoothDevices(false).then(setBtDevices).catch(() => {});
      window.island.weatherGet(false).then(setHeaderWeather).catch(() => {});
    }, 2800);

    const pollBt = window.setInterval(() => {
      window.island.listBluetoothDevices(false).then(setBtDevices).catch(() => {});
    }, 60_000);

    const unsubs = [
      window.island.on("settings:changed", setSettings),
      window.island.on("media:snapshot", setMediaSnap),
      window.island.on("system:status", setSystemStatus),
      window.island.on("timers:changed", setTimersSnap),
      window.island.on("shell:switch-module", (modId: ModuleId) => {
        setActiveModule(modId);
        setExpanded(true);
      }),
      window.island.on("shell:toggle-expand", () => {
        setExpanded((prev) => !prev);
      }),
      window.island.on("shell:force-collapse", () => {
        if (draggingRef.current.active || showCustomizeDock || showColorPicker || pinnedOpen) return;
        if (document.querySelector('[data-keep-open="true"]')) return;
        const activeTag = document.activeElement?.tagName;
        if (activeTag === "SELECT" || activeTag === "INPUT" || activeTag === "TEXTAREA") return;
        setExpanded(false);
      }),
    ];

    // Preload lazy module chunks during idle time so expanding & switching tabs is instantaneous
    const preloadTimer = window.setTimeout(() => {
      void Promise.all([
        loadHome(),
        loadMedia(),
        loadSystem(),
        loadWeather(),
        loadAssistant(),
        loadTimers(),
        loadNotes(),
        loadClipboard(),
        loadShelf(),
        loadClock(),
        loadUnits(),
        loadLinks(),
        loadQuickActions(),
        loadScreenTime(),
        loadDrop(),
        loadAiUsage(),
        loadConverter(),
        loadCapture(),
        loadTeleprompter(),
      ]).catch(() => {});
    }, 450);

    return () => {
      window.clearTimeout(initExtras);
      window.clearInterval(pollBt);
      window.clearTimeout(preloadTimer);
      unsubs.forEach((fn) => fn());
    };
  }, []);

  // Update CSS accent variable
  useEffect(() => {
    const accent = settings?.accentColor || "#22d3ee";
    document.documentElement.style.setProperty("--accent", accent);
    document.documentElement.style.setProperty("--accent-soft", `${accent}2b`);
    document.documentElement.style.setProperty("--accent-border", `${accent}66`);
  }, [settings?.accentColor]);

  // Compact idle clock text
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClockText(
        now.toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          hour12: (settings?.timeFormat || "12h") === "12h",
        })
      );
    };
    updateClock();
    const t = window.setInterval(updateClock, 15_000);
    return () => window.clearInterval(t);
  }, [settings?.timeFormat]);

  const activeTimerBadge = useMemo(() => {
    if (!timersSnap) return null;
    if (timersSnap.pomodoro?.running) {
      const rem = timersSnap.pomodoro.remainingSec || 0;
      const m = Math.floor(rem / 60);
      const s = String(rem % 60).padStart(2, "0");
      return `Focus ${m}:${s}`;
    }
    if (timersSnap.countdown?.running) {
      const rem = timersSnap.countdown.remainingSec || 0;
      const m = Math.floor(rem / 60);
      const s = String(rem % 60).padStart(2, "0");
      return `Timer ${m}:${s}`;
    }
    return null;
  }, [timersSnap]);

  const hasCompactActivity = Boolean(mediaSnap.active?.playing || activeTimerBadge);

  // Notify Electron main process of exact shell geometry
  useEffect(() => {
    const mode = expanded ? "expanded" : hasCompactActivity ? "compact" : "collapsed";
    const width = expanded ? EXPANDED_WIDTH : hasCompactActivity ? COMPACT_WIDTH : COLLAPSED_WIDTH;
    const height = expanded ? EXPANDED_HEIGHT : COLLAPSED_HEIGHT;
    window.island.setSurfaceState({ mode, width, height, activeModule });
  }, [expanded, hasCompactActivity, activeModule]);

  // Keyboard navigation inside island (Escape collapses)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowCustomizeDock(false);
        setShowColorPicker(false);
        setPinnedOpen(false);
        setExpanded(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const enabledModules: ModuleId[] = useMemo(() => {
    const enabled = new Set<ModuleId>(settings?.enabledModules ?? MODULE_MANIFESTS.map((m) => m.id));
    const order: ModuleId[] = settings?.dockOrder ?? MODULE_MANIFESTS.map((m) => m.id);
    const ordered = order.filter((id) => enabled.has(id));
    for (const m of MODULE_MANIFESTS) {
      if (enabled.has(m.id) && !ordered.includes(m.id)) ordered.push(m.id);
    }
    return ordered.length ? ordered : ["home", "media"];
  }, [settings?.enabledModules, settings?.dockOrder]);

  const currentManifest =
    MODULE_MANIFESTS.find((m) => m.id === activeModule) ?? MODULE_MANIFESTS[0];

  const handleMouseEnter = () => {
    if (collapseTimerRef.current) {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
    if ((settings?.expandTrigger || "hover") === "hover" && !expanded) {
      setExpanded(true);
    }
  };

  const handleMouseLeave = () => {
    if (draggingRef.current.active || showCustomizeDock || showColorPicker || pinnedOpen) return;
    if (document.querySelector('[data-keep-open="true"]')) return;
    if ((settings?.expandTrigger || "hover") !== "hover") return;
    // Keep open if user is actively typing or using a select dropdown inside the island
    const activeTag = document.activeElement?.tagName;
    if (activeTag === "SELECT" || activeTag === "INPUT" || activeTag === "TEXTAREA") return;
    const delay = Math.max(30, settings?.collapseDelayMs ?? 85);
    collapseTimerRef.current = window.setTimeout(() => {
      setExpanded(false);
    }, delay);
  };

  const startDragWindow = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button, input, select")) return;
    draggingRef.current = { active: true, lastX: e.screenX, lastY: e.screenY };
    const onMove = (ev: PointerEvent) => {
      if (!draggingRef.current.active) return;
      const dx = ev.screenX - draggingRef.current.lastX;
      const dy = ev.screenY - draggingRef.current.lastY;
      draggingRef.current.lastX = ev.screenX;
      draggingRef.current.lastY = ev.screenY;
      if (dx !== 0 || dy !== 0) {
        window.island.moveByDelta(dx, dy);
      }
    };
    const onUp = () => {
      draggingRef.current.active = false;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const toggleModuleVisibility = (modId: ModuleId) => {
    const curr: ModuleId[] = settings?.enabledModules ?? MODULE_MANIFESTS.map((m) => m.id);
    const next = curr.includes(modId)
      ? curr.filter((x) => x !== modId)
      : [...curr, modId];
    if (next.length === 0) return;
    window.island.updateSettings({ enabledModules: next });
    if (!next.includes(activeModule)) setActiveModule(next[0]);
  };

  const moveModuleInDock = (modId: ModuleId, dir: -1 | 1) => {
    const order = [...(settings?.dockOrder ?? MODULE_MANIFESTS.map((m) => m.id))];
    const idx = order.indexOf(modId);
    if (idx === -1) return;
    const target = idx + dir;
    if (target < 0 || target >= order.length) return;
    const tmp = order[idx];
    order[idx] = order[target];
    order[target] = tmp;
    window.island.updateSettings({ dockOrder: order });
  };

  const renderActiveModule = () => {
    switch (activeModule) {
      case "home":
        return (
          <HomeModule
            mediaSnap={mediaSnap}
            systemStatus={systemStatus}
            timersSnap={timersSnap}
            settings={settings}
            onNavigate={(mod) => setActiveModule(mod)}
          />
        );
      case "media":
        return (
          <MediaModule
            snapshot={mediaSnap}
            settings={settings}
          />
        );
      case "system":
        return <SystemModule systemStatus={systemStatus} />;
      case "notes":
        return <NotesModule />;
      case "timers":
        return <TimersModule initial={timersSnap} />;
      case "clipboard":
        return <ClipboardModule />;
      case "shelf":
        return <ShelfModule />;
      case "weather":
        return <WeatherModule settings={settings} />;
      case "clock":
        return <ClockModule settings={settings} />;
      case "units":
        return <UnitsModule />;
      case "links":
        return <LinksModule />;
      case "quick-actions":
        return <QuickActionsModule settings={settings} />;
      case "screentime":
        return <ScreenTimeModule settings={settings} />;
      case "drop":
        return <DropModule />;
      case "assistant":
        return <AssistantModule settings={settings} />;
      case "ai-usage":
        return <AiUsageModule settings={settings} />;
      case "converter":
        return <ConverterModule />;
      case "capture":
        return <CaptureModule />;
      case "teleprompter":
        return <TeleprompterModule />;
      default:
        return null;
    }
  };

  // Auto-rotate sticker every 30s when set to Random ("random" / "auto")
  useEffect(() => {
    if (!allStickers.length) return;
    const mode = settings?.currentSticker || "random";
    if (mode !== "random" && mode !== "auto") return;
    const t = window.setInterval(() => {
      pickRandomPlacement(allStickers, randomSticker.id);
    }, 30_000);
    return () => window.clearInterval(t);
  }, [allStickers.length, settings?.currentSticker, randomSticker.id]);

  // Change random sticker when active playing track changes
  const prevTrackRef = useRef<string>("");
  useEffect(() => {
    const title = mediaSnap.active?.title || "";
    if (!title || title === prevTrackRef.current) return;
    prevTrackRef.current = title;
    const mode = settings?.currentSticker || "random";
    if ((mode === "random" || mode === "auto") && allStickers.length > 0) {
      pickRandomPlacement(allStickers, randomSticker.id);
    }
  }, [mediaSnap.active?.title, settings?.currentSticker, allStickers.length]);

  const idleStyle = settings?.idleStyle || "eyes";
  const rawSticker = settings?.currentSticker || "random";
  const isRandomStickerMode = rawSticker === "random" || rawSticker === "auto";
  const stickerId = isRandomStickerMode ? randomSticker.id : rawSticker;

  const targetW = expanded ? EXPANDED_WIDTH : hasCompactActivity ? COMPACT_WIDTH : COLLAPSED_WIDTH;
  const targetH = expanded ? EXPANDED_HEIGHT : COLLAPSED_HEIGHT;

  return (
    <MotionConfig reducedMotion={settings?.reducedMotion ? "always" : "user"}>
      <div className="notch-root">
        <motion.div
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          initial={false}
          animate={{
            width: targetW,
            height: targetH,
            borderRadius: expanded ? 26 : 999,
          }}
          transition={{ type: "spring", stiffness: 780, damping: 46, mass: 0.36 }}
          className={`notch-shell ${expanded ? "expanded-panel" : "collapsed-pill"}`}
          onClick={() => {
            if (!expanded) setExpanded(true);
          }}
        >
          {!expanded ? (
            /* COLLAPSED / COMPACT LIVE ACTIVITY PILL */
            <div
              onPointerDown={startDragWindow}
              style={{
                height: "100%",
                padding: "0 14px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                cursor: "pointer",
              }}
            >
              {mediaSnap.active?.playing ? (
                <>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: 1 }}>
                    {mediaSnap.active.artDataUrl ? (
                      <img
                        src={mediaSnap.active.artDataUrl}
                        alt=""
                        style={{ width: 24, height: 24, borderRadius: 6, objectFit: "cover", flexShrink: 0 }}
                      />
                    ) : (
                      <StickerBadge stickerId={stickerId} size={22} spinning />
                    )}
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {mediaSnap.active.title}
                    </span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                    {activeTimerBadge && (
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 600,
                          color: "var(--accent)",
                          background: "var(--accent-soft)",
                          padding: "2px 6px",
                          borderRadius: 99,
                        }}
                      >
                        {activeTimerBadge}
                      </span>
                    )}
                    <div style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 14 }}>
                      {[0.45, 0.9, 0.65, 1.0, 0.5].map((h, i) => (
                        <span
                          key={i}
                          style={{
                            width: 2.5,
                            height: Math.round(h * 13),
                            background: "var(--accent)",
                            borderRadius: 2,
                          }}
                        />
                      ))}
                    </div>
                  </div>
                </>
              ) : activeTimerBadge ? (
                <div style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <StickerBadge stickerId={stickerId} size={22} />
                  <span style={{ fontSize: 12, fontWeight: 600, color: "var(--accent)" }}>
                    {activeTimerBadge}
                  </span>
                  <span style={{ fontSize: 11, color: "var(--muted)" }}>{clockText}</span>
                </div>
              ) : (
                <div style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    {idleStyle === "sticker" ? (
                      <span
                        title="Click to switch sticker randomly"
                        onClick={(e) => {
                          e.stopPropagation();
                          pickRandomPlacement(allStickers, randomSticker.id);
                          if (!isRandomStickerMode && allStickers.length > 0) {
                            const next = allStickers[Math.floor(Math.random() * allStickers.length)];
                            if (next) window.island.updateSettings({ currentSticker: next.id });
                          }
                        }}
                        style={{
                          display: "inline-flex",
                          transform: `rotate(${randomSticker.angle}deg) translate(${randomSticker.dx}px, ${randomSticker.dy}px)`,
                          transition: "transform 220ms cubic-bezier(0.3, 1.4, 0.5, 1)",
                          filter: "drop-shadow(0 2px 6px rgba(0,0,0,0.6))",
                        }}
                      >
                        <StickerBadge stickerId={stickerId} size={26} />
                      </span>
                    ) : (
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: 99,
                          background: "var(--accent)",
                          boxShadow: "0 0 8px var(--accent)",
                        }}
                      />
                    )}
                    <span style={{ fontSize: 11.5, fontWeight: 600, letterSpacing: "-0.01em" }}>
                      Media Island
                    </span>
                  </div>

                  {idleStyle === "sticker" && (
                    <span style={{ fontSize: 10, color: "var(--muted)", fontWeight: 500 }}>
                      {isRandomStickerMode ? "Auto" : clockText}
                    </span>
                  )}

                  {idleStyle === "eyes" && (
                    <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                      <span
                        className="idle-eye"
                        style={{ width: 6, height: 9, borderRadius: 99, background: "var(--accent)" }}
                      />
                      <span
                        className="idle-eye"
                        style={{
                          width: 6,
                          height: 9,
                          borderRadius: 99,
                          background: "var(--accent)",
                          animationDelay: "0.08s",
                        }}
                      />
                    </div>
                  )}

                  {idleStyle === "wave" && (
                    <div style={{ display: "flex", alignItems: "center", gap: 2.5 }}>
                      {[4, 8, 5, 9, 4].map((px, i) => (
                        <span
                          key={i}
                          style={{ width: 2, height: px, borderRadius: 2, background: "var(--accent)", opacity: 0.75 }}
                        />
                      ))}
                    </div>
                  )}

                  {idleStyle === "clock" && (
                    <span style={{ fontSize: 11, color: "var(--muted)", fontWeight: 500 }}>
                      {clockText}
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* EXPANDED NOTCH WORKSPACE */
            <div style={{ display: "flex", flexDirection: "column", width: EXPANDED_WIDTH - 2, height: EXPANDED_HEIGHT - 2 }}>
              {/* TOP HEADER (Draggable) */}
              <div
                onPointerDown={startDragWindow}
                style={{
                  height: 44,
                  padding: "0 14px",
                  borderBottom: "1px solid rgba(255,255,255,0.07)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  cursor: "grab",
                  flexShrink: 0,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
                  <span
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 8,
                      background: "var(--accent-soft)",
                      border: "1px solid var(--accent-border)",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: "var(--accent)",
                      flexShrink: 0,
                    }}
                  >
                    <ModuleIcon name={currentManifest.icon} size={14} />
                  </span>
                  <div style={{ minWidth: 0, whiteSpace: "nowrap" }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.1 }}>
                      {currentManifest.name}
                    </div>
                    <div style={{ fontSize: 10, color: "var(--muted)" }}>
                      {currentManifest.shortName} · {currentManifest.defaultShortcut || "Dock"}
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 5, position: "relative", flexShrink: 0 }}>
                  {headerWeather && (
                    <button
                      type="button"
                      onClick={() => setActiveModule("weather")}
                      title={`${headerWeather.locationName}: ${headerWeather.conditionLabel}`}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        fontSize: 11,
                        padding: "2px 8px",
                        borderRadius: 99,
                        border: "none",
                        background: "rgba(255,255,255,0.05)",
                        color: "var(--text)",
                        cursor: "pointer",
                      }}
                    >
                      <WeatherVisual
                        code={headerWeather.weatherCode}
                        windKph={headerWeather.windKph}
                        isDay={headerWeather.isDay ?? true}
                        size={18}
                        animated={false}
                      />
                      <span>{Math.round(headerWeather.currentTempC)}°</span>
                    </button>
                  )}

                  {btDevices.find((d) => d.connected) && (() => {
                    const activeBt = btDevices.find((d) => d.connected)!;
                    return (
                      <button
                        type="button"
                        onClick={() => setActiveModule("system")}
                        title={`Bluetooth connected: ${activeBt.name}`}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          fontSize: 10.5,
                          padding: "3px 8px",
                          borderRadius: 99,
                          border: "1px solid rgba(56,189,248,0.28)",
                          background: "rgba(56,189,248,0.12)",
                          color: "#7dd3fc",
                          cursor: "pointer",
                          maxWidth: 145,
                        }}
                      >
                        <Bluetooth size={11} />
                        <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {activeBt.name}
                        </span>
                        {activeBt.batteryPct >= 0 && <strong>{activeBt.batteryPct}%</strong>}
                      </button>
                    );
                  })()}

                  {systemStatus?.hasBattery && systemStatus.batteryPct >= 0 && (
                    <div
                      title={systemStatus.pluggedIn ? "Plugged in" : "On battery"}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        fontSize: 11,
                        padding: "3px 8px",
                        borderRadius: 99,
                        background: "rgba(255,255,255,0.05)",
                        color: systemStatus.batteryPct < 20 && !systemStatus.pluggedIn ? "var(--danger)" : "var(--text)",
                      }}
                    >
                      {systemStatus.pluggedIn ? <BatteryCharging size={12} color="#10b981" /> : <Battery size={12} />}
                      <span>{Math.round(systemStatus.batteryPct)}%</span>
                    </div>
                  )}

                  {settings?.customPosition && (
                    <button
                      type="button"
                      className="btn-icon"
                      style={{ width: 28, height: 28 }}
                      title="Snap back to Top-Center"
                      onClick={() => window.island.snapToTopCenter()}
                    >
                      <LocateFixed size={13} />
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn-icon"
                    style={{
                      width: 28,
                      height: 28,
                      color: pinnedOpen ? "var(--accent)" : undefined,
                      background: pinnedOpen ? "var(--accent-soft)" : undefined,
                      borderColor: pinnedOpen ? "var(--accent-border)" : undefined,
                    }}
                    title={pinnedOpen ? "Unpin (auto-collapse on mouse leave)" : "Pin open (stay expanded when cursor leaves)"}
                    onClick={() => setPinnedOpen((v) => !v)}
                  >
                    {pinnedOpen ? <PinOff size={13} /> : <Pin size={13} />}
                  </button>

                  <button
                    type="button"
                    className="btn-icon"
                    style={{ width: 28, height: 28 }}
                    title="Quick accent color"
                    onClick={() => {
                      setShowColorPicker((v) => !v);
                      setShowCustomizeDock(false);
                    }}
                  >
                    <Palette size={13} style={{ color: "var(--accent)" }} />
                  </button>

                  <button
                    type="button"
                    className="btn-icon"
                    style={{ width: 28, height: 28 }}
                    title="Settings"
                    onClick={() => window.island.openSettings()}
                  >
                    <Settings size={13} />
                  </button>

                  <button
                    type="button"
                    className="btn-icon"
                    style={{ width: 28, height: 28 }}
                    title="Turn off Island overlay (reopen from tray or shortcut)"
                    onClick={() => {
                      setExpanded(false);
                      window.island.hideIsland();
                    }}
                  >
                    <X size={14} />
                  </button>

                  {showColorPicker && (
                    <div
                      className="card"
                      style={{
                        position: "absolute",
                        top: 34,
                        right: 40,
                        zIndex: 40,
                        display: "flex",
                        gap: 7,
                        padding: 8,
                        background: "#12151e",
                      }}
                    >
                      {QUICK_ACCENTS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => {
                            window.island.updateSettings({ accentColor: hex });
                            setShowColorPicker(false);
                          }}
                          style={{
                            width: 18,
                            height: 18,
                            borderRadius: 99,
                            background: hex,
                            border: settings?.accentColor === hex ? "2px solid #fff" : "none",
                            cursor: "pointer",
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* MAIN MODULE CONTENT AREA */}
              <div style={{ flex: 1, minHeight: 0, overflowY: "auto", overflowX: "hidden", padding: "12px 14px" }}>
                <ModuleErrorBoundary moduleKey={activeModule}>
                  <Suspense
                    fallback={
                      <div style={{ display: "flex", height: "100%", alignItems: "center", justifyContent: "center", color: "var(--muted)", fontSize: 12 }}>
                        Loading {currentManifest.name}...
                      </div>
                    }
                  >
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={activeModule}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.13, ease: [0.22, 1, 0.36, 1] }}
                        style={{ height: "100%" }}
                      >
                        {renderActiveModule()}
                      </motion.div>
                    </AnimatePresence>
                  </Suspense>
                </ModuleErrorBoundary>
              </div>

              {/* BOTTOM REORDERABLE DOCK */}
              <div
                style={{
                  height: 48,
                  padding: "0 12px",
                  borderTop: "1px solid rgba(255,255,255,0.07)",
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                  position: "relative",
                  flexShrink: 0,
                  overflowX: "auto",
                }}
              >
                {enabledModules.map((modId) => {
                  const man = MODULE_MANIFESTS.find((m) => m.id === modId);
                  if (!man) return null;
                  const active = activeModule === modId;
                  const shortcut = settings?.shortcuts?.modules?.[modId] || man.defaultShortcut;
                  return (
                    <button
                      key={modId}
                      type="button"
                      title={shortcut ? `${man.name} (${shortcut})` : man.name}
                      onClick={() => setActiveModule(modId)}
                      style={{
                        position: "relative",
                        height: 32,
                        padding: active ? "0 10px" : "0 8px",
                        borderRadius: 10,
                        border: "1px solid transparent",
                        background: "transparent",
                        color: active ? "#fff" : "var(--muted)",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: 11,
                        fontWeight: active ? 600 : 500,
                        cursor: "pointer",
                        flexShrink: 0,
                        transition: "color 140ms ease",
                      }}
                    >
                      {active && (
                        <motion.span
                          layoutId="notch-dock-pill"
                          transition={{ type: "spring", stiffness: 640, damping: 40, mass: 0.45 }}
                          style={{
                            position: "absolute",
                            inset: 0,
                            borderRadius: 10,
                            background: "var(--accent-soft)",
                            border: "1px solid var(--accent-border)",
                            zIndex: 0,
                          }}
                        />
                      )}
                      <span style={{ position: "relative", zIndex: 1, display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <ModuleIcon name={man.icon} size={14} />
                        {active && <span>{man.shortName}</span>}
                      </span>
                    </button>
                  );
                })}

                <div style={{ flex: 1 }} />

                <button
                  type="button"
                  className="btn-icon"
                  style={{ width: 30, height: 30, flexShrink: 0 }}
                  title="Customize & reorder modules"
                  onClick={() => {
                    setShowCustomizeDock((v) => !v);
                    setShowColorPicker(false);
                  }}
                >
                  <Plus size={14} />
                </button>

                {showCustomizeDock && (
                  <div
                    className="card"
                    style={{
                      position: "fixed",
                      bottom: 56,
                      right: 14,
                      width: 290,
                      maxHeight: 280,
                      overflowY: "auto",
                      background: "#12151e",
                      zIndex: 50,
                      boxShadow: "0 12px 30px rgba(0,0,0,0.65)",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                      <span style={{ fontSize: 12, fontWeight: 600 }}>Customize Dock</span>
                      <button
                        type="button"
                        className="pill-btn"
                        onClick={() => setShowCustomizeDock(false)}
                      >
                        Done
                      </button>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      {(settings?.dockOrder ?? MODULE_MANIFESTS.map((m) => m.id)).map((modId: ModuleId) => {
                        const man = MODULE_MANIFESTS.find((m) => m.id === modId);
                        if (!man) return null;
                        const enabled = enabledModules.includes(modId);
                        return (
                          <div
                            key={modId}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              padding: "4px 6px",
                              borderRadius: 8,
                              background: "rgba(255,255,255,0.03)",
                            }}
                          >
                            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11.5, cursor: "pointer" }}>
                              <input
                                type="checkbox"
                                checked={enabled}
                                onChange={() => toggleModuleVisibility(modId)}
                              />
                              <ModuleIcon name={man.icon} size={13} />
                              <span>{man.name}</span>
                            </label>
                            <div style={{ display: "flex", gap: 2 }}>
                              <button
                                type="button"
                                className="btn-icon"
                                style={{ width: 22, height: 22 }}
                                onClick={() => moveModuleInDock(modId, -1)}
                              >
                                <ChevronLeft size={12} />
                              </button>
                              <button
                                type="button"
                                className="btn-icon"
                                style={{ width: 22, height: 22 }}
                                onClick={() => moveModuleInDock(modId, 1)}
                              >
                                <ChevronRight size={12} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </MotionConfig>
  );
};
