use std::io::{self, BufRead, Write};
use std::sync::{Arc, Mutex};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[cfg(target_os = "windows")]
mod gsmtc;
#[cfg(target_os = "windows")]
mod wasapi_fft;
#[cfg(target_os = "windows")]
mod audio_sys;
#[cfg(target_os = "windows")]
mod clipboard;

#[cfg(target_os = "linux")]
mod linux_core;
#[cfg(target_os = "linux")]
use linux_core as gsmtc;
#[cfg(target_os = "linux")]
use linux_core as wasapi_fft;
#[cfg(target_os = "linux")]
use linux_core as audio_sys;
#[cfg(target_os = "linux")]
use linux_core as clipboard;

#[derive(Clone)]
pub struct Emitter {
    out: Arc<Mutex<io::BufWriter<io::Stdout>>>,
}

impl Emitter {
    pub fn new() -> Self {
        Self {
            out: Arc::new(Mutex::new(io::BufWriter::new(io::stdout()))),
        }
    }

    pub fn emit<T: Serialize>(&self, payload: &T) {
        if let Ok(line) = serde_json::to_string(payload) {
            if let Ok(mut guard) = self.out.lock() {
                let _ = guard.write_all(line.as_bytes());
                let _ = guard.write_all(b"\n");
                let _ = guard.flush();
            }
        }
    }
}

#[derive(Deserialize, Debug)]
#[serde(tag = "type", rename_all = "snake_case")]
enum InCommand {
    Ping { id: Option<String> },
    GetSessions { id: Option<String> },
    MediaCmd {
        id: Option<String>,
        #[serde(rename = "sessionId")]
        session_id: Option<String>,
        cmd: String,
        value: Option<Value>,
    },
    SetFft {
        enabled: bool,
    },
    GetSystemStatus { id: Option<String> },
    SetVolume { id: Option<String>, level: i32 },
    SetMute { id: Option<String>, muted: bool },
    SetBrightness { id: Option<String>, level: i32 },
    ListAudioDevices { id: Option<String> },
    SetAudioDevice {
        id: Option<String>,
        #[serde(rename = "deviceId")]
        device_id: String,
    },
    GetActivityState { id: Option<String> },
    SetClipboardWatch { enabled: bool },
    SetClipboardText { id: Option<String>, text: String },
    SystemPower { id: Option<String>, action: String },
    LaunchTarget { id: Option<String>, target: String },
    GetDeviceLocation { id: Option<String> },
    Shutdown,
}

fn main() {
    let args: Vec<String> = std::env::args().collect();

    // Optional one-shot CLI diagnostic mode for smoke tests (--status / --sessions)
    if args.iter().any(|a| a == "--oneshot-status") {
        let status = audio_sys::collect_system_status(true);
        println!("{}", serde_json::to_string(&status).unwrap_or_default());
        return;
    }
    if args.iter().any(|a| a == "--oneshot-sessions") {
        let snap = gsmtc::oneshot_sessions();
        println!("{}", serde_json::to_string(&snap).unwrap_or_default());
        return;
    }

    let emitter = Emitter::new();

    // Start GSMTC manager thread
    let gsmtc_tx = gsmtc::start_gsmtc(emitter.clone());

    // Start WASAPI Loopback FFT controller
    let fft_ctrl = wasapi_fft::start_fft_worker(emitter.clone());

    // Start Privacy-Aware Clipboard Listener
    clipboard::start_clipboard_watcher(emitter.clone());

    emitter.emit(&serde_json::json!({
        "type": "ready",
        "version": env!("CARGO_PKG_VERSION"),
        "pid": std::process::id(),
    }));

    let stdin = io::stdin();
    for line_res in stdin.lock().lines() {
        let line = match line_res {
            Ok(l) => l,
            Err(_) => break,
        };
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        match serde_json::from_str::<InCommand>(trimmed) {
            Ok(InCommand::Ping { id }) => {
                emitter.emit(&serde_json::json!({ "type": "pong", "id": id, "ts": chrono_ms() }));
            }
            Ok(InCommand::GetSessions { id }) => {
                let _ = gsmtc_tx.send(gsmtc::GsmtcRequest::Refresh(id));
            }
            Ok(InCommand::MediaCmd { id, session_id, cmd, value }) => {
                let _ = gsmtc_tx.send(gsmtc::GsmtcRequest::Command { id, session_id, cmd, value });
            }
            Ok(InCommand::SetFft { enabled }) => {
                fft_ctrl.set_enabled(enabled);
            }
            Ok(InCommand::GetSystemStatus { id }) => {
                let status = audio_sys::collect_system_status(false);
                emitter.emit(&serde_json::json!({ "type": "system_status", "id": id, "data": status }));
            }
            Ok(InCommand::SetVolume { id, level }) => {
                let vol = audio_sys::set_master_volume(level);
                emitter.emit(&serde_json::json!({ "type": "ack", "id": id, "cmd": "set_volume", "value": vol }));
            }
            Ok(InCommand::SetMute { id, muted }) => {
                let res = audio_sys::set_master_mute(muted);
                emitter.emit(&serde_json::json!({ "type": "ack", "id": id, "cmd": "set_mute", "value": res }));
            }
            Ok(InCommand::SetBrightness { id, level }) => {
                let b = audio_sys::set_brightness(level);
                emitter.emit(&serde_json::json!({ "type": "ack", "id": id, "cmd": "set_brightness", "value": b }));
            }
            Ok(InCommand::ListAudioDevices { id }) => {
                let devs = audio_sys::list_audio_output_devices();
                emitter.emit(&serde_json::json!({ "type": "audio_devices", "id": id, "devices": devs }));
            }
            Ok(InCommand::SetAudioDevice { id, device_id }) => {
                let ok = audio_sys::set_default_audio_device(&device_id);
                emitter.emit(&serde_json::json!({ "type": "ack", "id": id, "cmd": "set_audio_device", "ok": ok }));
            }
            Ok(InCommand::GetActivityState { id }) => {
                let act = audio_sys::get_activity_state();
                emitter.emit(&serde_json::json!({ "type": "activity_state", "id": id, "data": act }));
            }
            Ok(InCommand::SetClipboardWatch { enabled }) => {
                clipboard::set_clipboard_watcher_enabled(enabled);
            }
            Ok(InCommand::SetClipboardText { id, text }) => {
                let ok = clipboard::set_clipboard_text(&text);
                emitter.emit(&serde_json::json!({ "type": "ack", "id": id, "cmd": "set_clipboard_text", "ok": ok }));
            }
            Ok(InCommand::SystemPower { id, action }) => {
                let ok = audio_sys::system_power(&action);
                emitter.emit(&serde_json::json!({ "type": "ack", "id": id, "cmd": "system_power", "ok": ok }));
            }
            Ok(InCommand::LaunchTarget { id, target }) => {
                let ok = audio_sys::launch_target(&target);
                emitter.emit(&serde_json::json!({ "type": "ack", "id": id, "cmd": "launch_target", "ok": ok }));
            }
            Ok(InCommand::GetDeviceLocation { id }) => {
                let em = emitter.clone();
                std::thread::spawn(move || {
                    let loc = audio_sys::get_device_location();
                    em.emit(&serde_json::json!({ "type": "device_location", "id": id, "data": loc }));
                });
            }
            Ok(InCommand::Shutdown) => break,
            Err(err) => {
                emitter.emit(&serde_json::json!({
                    "type": "error",
                    "scope": "protocol",
                    "message": err.to_string(),
                }));
            }
        }
    }
}

pub fn chrono_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}
