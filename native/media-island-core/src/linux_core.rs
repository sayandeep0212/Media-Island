use std::fs;
use std::io::Write;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Sender};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use serde_json::{json, Value};

use crate::Emitter;

static CLIPBOARD_ENABLED: AtomicBool = AtomicBool::new(false);

pub enum GsmtcRequest {
    Refresh(Option<String>),
    Command {
        id: Option<String>,
        session_id: String,
        cmd: String,
        value: Option<Value>,
    },
}

pub struct FftController {
    enabled: AtomicBool,
}

impl FftController {
    pub fn set_enabled(&self, enabled: bool) {
        self.enabled.store(enabled, Ordering::Relaxed);
    }
}

pub fn start_fft_worker(_emitter: Emitter) -> FftController {
    FftController {
        enabled: AtomicBool::new(false),
    }
}

fn run_cmd(bin: &str, args: &[&str]) -> Option<String> {
    let out = Command::new(bin)
        .args(args)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn query_mpris_sessions() -> Value {
    let players_raw = run_cmd("playerctl", &["--list-all"]).unwrap_or_default();
    let players: Vec<&str> = players_raw
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty())
        .collect();

    let mut sessions = Vec::new();
    let mut active_id: Option<String> = None;

    for player in players {
        let fmt = "{{status}}\t{{title}}\t{{artist}}\t{{album}}\t{{mpris:length}}\t{{position}}\t{{mpris:artUrl}}";
        let meta = run_cmd("playerctl", &["-p", player, "metadata", "--format", fmt])
            .unwrap_or_default();
        let parts: Vec<&str> = meta.split('\t').collect();
        let status_str = parts.first().copied().unwrap_or("Stopped");
        let title = parts.get(1).copied().unwrap_or("");
        let artist = parts.get(2).copied().unwrap_or("");
        let album = parts.get(3).copied().unwrap_or("");
        let length_us: u64 = parts.get(4).and_then(|s| s.parse().ok()).unwrap_or(0);
        let pos_us: u64 = parts.get(5).and_then(|s| s.parse().ok()).unwrap_or(0);
        let art_url = parts.get(6).copied().unwrap_or("");

        let playback_status = match status_str {
            "Playing" => "Playing",
            "Paused" => "Paused",
            _ => "Stopped",
        };
        if active_id.is_none() && playback_status == "Playing" {
            active_id = Some(player.to_string());
        }

        sessions.push(json!({
            "id": player,
            "appName": player.split('.').next().unwrap_or(player),
            "title": title,
            "artist": artist,
            "album": album,
            "playbackStatus": playback_status,
            "positionMs": pos_us / 1000,
            "durationMs": length_us / 1000,
            "artUrl": if art_url.is_empty() { Value::Null } else { json!(art_url) },
            "canPlayPause": true,
            "canNext": true,
            "canPrevious": true,
            "canSeek": length_us > 0,
        }));
    }

    if active_id.is_none() {
        active_id = sessions
            .first()
            .and_then(|s| s.get("id").and_then(|v| v.as_str()).map(|s| s.to_string()));
    }

    json!({
        "sessions": sessions,
        "activeSessionId": active_id,
        "updatedAt": now_ms(),
    })
}

pub fn oneshot_sessions() -> Value {
    query_mpris_sessions()
}

pub fn start_gsmtc(emitter: Emitter) -> Sender<GsmtcRequest> {
    let (tx, rx) = mpsc::channel::<GsmtcRequest>();
    thread::spawn(move || {
        let mut last_json = String::new();
        loop {
            while let Ok(req) = rx.try_recv() {
                match req {
                    GsmtcRequest::Refresh(id) => {
                        let snap = query_mpris_sessions();
                        emitter.emit(&json!({ "type": "sessions", "id": id, "data": snap }));
                    }
                    GsmtcRequest::Command { id, session_id, cmd, value } => {
                        let ok = match cmd.as_str() {
                            "play" => run_cmd("playerctl", &["-p", &session_id, "play"]).is_some(),
                            "pause" => run_cmd("playerctl", &["-p", &session_id, "pause"]).is_some(),
                            "toggle" | "play_pause" => run_cmd("playerctl", &["-p", &session_id, "play-pause"]).is_some(),
                            "next" => run_cmd("playerctl", &["-p", &session_id, "next"]).is_some(),
                            "previous" | "prev" => run_cmd("playerctl", &["-p", &session_id, "previous"]).is_some(),
                            "stop" => run_cmd("playerctl", &["-p", &session_id, "stop"]).is_some(),
                            "seek" => {
                                if let Some(ms) = value.as_ref().and_then(|v| v.as_f64()) {
                                    let secs = format!("{:.2}", ms / 1000.0);
                                    run_cmd("playerctl", &["-p", &session_id, "position", &secs]).is_some()
                                } else {
                                    false
                                }
                            }
                            _ => false,
                        };
                        emitter.emit(&json!({ "type": "media_cmd_result", "id": id, "ok": ok }));
                        let snap = query_mpris_sessions();
                        emitter.emit(&json!({ "type": "sessions", "data": snap }));
                    }
                }
            }

            let snap = query_mpris_sessions();
            if let Ok(serialized) = serde_json::to_string(&snap) {
                if serialized != last_json {
                    last_json = serialized;
                    emitter.emit(&json!({ "type": "sessions", "data": snap }));
                }
            }
            thread::sleep(Duration::from_millis(900));
        }
    });
    tx
}

fn read_linux_volume() -> (f64, bool) {
    if let Some(out) = run_cmd("pactl", &["get-sink-volume", "@DEFAULT_SINK@"]) {
        if let Some(pct_pos) = out.find('%') {
            let prefix = &out[..pct_pos];
            if let Some(num_str) = prefix.split_whitespace().last() {
                if let Ok(pct) = num_str.parse::<f64>() {
                    let muted = run_cmd("pactl", &["get-sink-mute", "@DEFAULT_SINK@"])
                        .map(|m| m.contains("yes"))
                        .unwrap_or(false);
                    return ((pct / 100.0).clamp(0.0, 1.0), muted);
                }
            }
        }
    }
    if let Some(out) = run_cmd("wpctl", &["get-volume", "@DEFAULT_AUDIO_SINK@"]) {
        let muted = out.contains("[MUTED]");
        if let Some(val_str) = out.split_whitespace().nth(1) {
            if let Ok(val) = val_str.parse::<f64>() {
                return (val.clamp(0.0, 1.0), muted);
            }
        }
    }
    (0.5, false)
}

fn read_mem_percent() -> f64 {
    if let Ok(content) = fs::read_to_string("/proc/meminfo") {
        let mut total_kb: f64 = 0.0;
        let mut avail_kb: f64 = 0.0;
        for line in content.lines() {
            if line.starts_with("MemTotal:") {
                total_kb = line.split_whitespace().nth(1).and_then(|v| v.parse().ok()).unwrap_or(0.0);
            } else if line.starts_with("MemAvailable:") {
                avail_kb = line.split_whitespace().nth(1).and_then(|v| v.parse().ok()).unwrap_or(0.0);
            }
        }
        if total_kb > 0.0 {
            return (((total_kb - avail_kb) / total_kb) * 100.0).clamp(0.0, 100.0);
        }
    }
    0.0
}

fn read_battery() -> (Option<f64>, Option<bool>) {
    if let Ok(entries) = fs::read_dir("/sys/class/power_supply") {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with("BAT") {
                let cap = fs::read_to_string(entry.path().join("capacity"))
                    .ok()
                    .and_then(|s| s.trim().parse::<f64>().ok());
                let status = fs::read_to_string(entry.path().join("status")).ok();
                let charging = status.map(|s| s.trim().eq_ignore_ascii_case("Charging"));
                return (cap, charging);
            }
        }
    }
    (None, None)
}

pub fn collect_system_status(_fast: bool) -> Value {
    let (volume, muted) = read_linux_volume();
    let ram_pct = read_mem_percent();
    let (battery_pct, charging) = read_battery();

    json!({
        "volume": volume,
        "muted": muted,
        "brightness": Value::Null,
        "cpuPercent": 0.0,
        "ramPercent": ram_pct,
        "batteryPercent": battery_pct,
        "batteryCharging": charging,
        "platform": "linux",
    })
}

pub fn set_master_volume(level: f64) -> Value {
    let clamped = level.clamp(0.0, 1.0);
    let pct = format!("{}%", (clamped * 100.0).round() as i32);
    let ok = run_cmd("pactl", &["set-sink-volume", "@DEFAULT_SINK@", &pct]).is_some()
        || run_cmd("wpctl", &["set-volume", "@DEFAULT_AUDIO_SINK@", &format!("{:.2}", clamped)]).is_some();
    json!({ "ok": ok, "volume": clamped })
}

pub fn set_master_mute(muted: bool) -> Value {
    let val = if muted { "1" } else { "0" };
    let ok = run_cmd("pactl", &["set-sink-mute", "@DEFAULT_SINK@", val]).is_some()
        || run_cmd("wpctl", &["set-mute", "@DEFAULT_AUDIO_SINK@", val]).is_some();
    json!({ "ok": ok, "muted": muted })
}

pub fn set_brightness(level: f64) -> Value {
    let pct = format!("{}%", (level.clamp(0.0, 1.0) * 100.0).round() as i32);
    let ok = run_cmd("brightnessctl", &["set", &pct]).is_some();
    json!({ "ok": ok, "brightness": level.clamp(0.0, 1.0) })
}

pub fn list_audio_output_devices() -> Value {
    let mut devices = Vec::new();
    let default_sink = run_cmd("pactl", &["get-default-sink"]).unwrap_or_default();
    if let Some(out) = run_cmd("pactl", &["list", "short", "sinks"]) {
        for line in out.lines() {
            let cols: Vec<&str> = line.split('\t').collect();
            if cols.len() >= 2 {
                let id = cols[1].trim();
                devices.push(json!({
                    "id": id,
                    "name": id,
                    "isDefault": id == default_sink,
                }));
            }
        }
    }
    json!(devices)
}

pub fn set_default_audio_device(device_id: &str) -> bool {
    run_cmd("pactl", &["set-default-sink", device_id]).is_some()
}

pub fn get_activity_state() -> Value {
    json!({
        "idleMs": 0,
        "fullscreen": false,
        "activeApp": Value::Null,
    })
}

pub fn system_power(action: &str) -> bool {
    match action {
        "sleep" | "suspend" => run_cmd("systemctl", &["suspend"]).is_some(),
        "lock" => run_cmd("loginctl", &["lock-session"]).is_some(),
        "shutdown" | "poweroff" => run_cmd("systemctl", &["poweroff"]).is_some(),
        "restart" | "reboot" => run_cmd("systemctl", &["reboot"]).is_some(),
        _ => false,
    }
}

pub fn launch_target(target: &str) -> bool {
    Command::new("xdg-open")
        .arg(target)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .is_ok()
}

pub fn get_device_location() -> Value {
    json!({ "ok": false, "error": "Geolocation not available on Linux sidecar" })
}

fn read_clipboard_text() -> Option<String> {
    run_cmd("wl-paste", &["--no-newline"])
        .or_else(|| run_cmd("xclip", &["-o", "-selection", "clipboard"]))
}

pub fn start_clipboard_watcher(emitter: Emitter) {
    thread::spawn(move || {
        let mut last = String::new();
        loop {
            if CLIPBOARD_ENABLED.load(Ordering::Relaxed) {
                if let Some(text) = read_clipboard_text() {
                    if !text.is_empty() && text != last {
                        last = text.clone();
                        emitter.emit(&json!({
                            "type": "clipboard_changed",
                            "text": text,
                            "ts": now_ms(),
                        }));
                    }
                }
            }
            thread::sleep(Duration::from_millis(1200));
        }
    });
}

pub fn set_clipboard_watcher_enabled(enabled: bool) {
    CLIPBOARD_ENABLED.store(enabled, Ordering::Relaxed);
}

pub fn set_clipboard_text(text: &str) -> bool {
    for (bin, args) in [
        ("wl-copy", &[][..]),
        ("xclip", &["-selection", "clipboard"][..]),
    ] {
        if let Ok(mut child) = Command::new(bin)
            .args(args)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
        {
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(text.as_bytes());
            }
            if let Ok(status) = child.wait() {
                if status.success() {
                    return true;
                }
            }
        }
    }
    false
}
