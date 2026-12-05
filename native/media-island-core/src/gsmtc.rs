use std::collections::HashMap;
use std::fs;
use std::io::Cursor;
use std::path::PathBuf;
use std::sync::mpsc;
use std::time::Duration;

use base64::Engine;
use image::imageops::FilterType;
use image::ImageFormat;
use serde::Serialize;
use serde_json::Value;

use windows::Foundation::TypedEventHandler;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession,
    GlobalSystemMediaTransportControlsSessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    MediaPropertiesChangedEventArgs,
    PlaybackInfoChangedEventArgs,
    SessionsChangedEventArgs,
    TimelinePropertiesChangedEventArgs,
};
use windows::Media::{MediaPlaybackAutoRepeatMode, MediaPlaybackType};
use windows::Storage::Streams::{Buffer, InputStreamOptions};
use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};

use crate::audio_sys::{press_media_key, send_spotify_app_command};
use crate::Emitter;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MediaControlsSupport {
    pub play: bool,
    pub pause: bool,
    pub next: bool,
    pub prev: bool,
    pub seek: bool,
    pub shuffle: bool,
    pub repeat: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SessionDto {
    pub session_id: String,
    pub app_id: String,
    pub app_name: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub status: String,
    pub playing: bool,
    pub playback_type: String,
    pub position_sec: f64,
    pub duration_sec: f64,
    pub start_sec: f64,
    pub end_sec: f64,
    pub is_live: bool,
    pub last_updated_ms: u64,
    pub art_hash: String,
    pub art_data_url: String,
    pub shuffle_active: Option<bool>,
    pub repeat_mode: String,
    pub controls: MediaControlsSupport,
}

pub enum GsmtcRequest {
    Refresh(Option<String>),
    Command {
        id: Option<String>,
        session_id: Option<String>,
        cmd: String,
        value: Option<Value>,
    },
    InternalEvent,
}

fn friendly_app_name(aumid: &str) -> String {
    let lower = aumid.to_lowercase();
    if lower.contains("spotify") { return "Spotify".into(); }
    if lower.contains("chrome") { return "Google Chrome".into(); }
    if lower.contains("msedge") || lower.contains("edge") { return "Microsoft Edge".into(); }
    if lower.contains("firefox") { return "Mozilla Firefox".into(); }
    if lower.contains("brave") { return "Brave".into(); }
    if lower.contains("opera") { return "Opera".into(); }
    if lower.contains("arc") { return "Arc".into(); }
    if lower.contains("vlc") { return "VLC Media Player".into(); }
    if lower.contains("foobar") { return "foobar2000".into(); }
    if lower.contains("mpc-hc") || lower.contains("mpc-be") { return "MPC Player".into(); }
    if lower.contains("applemusic") || lower.contains("itunes") { return "Apple Music".into(); }
    if lower.contains("amazonmusic") { return "Amazon Music".into(); }
    if lower.contains("tidal") { return "TIDAL".into(); }
    if lower.contains("deezer") { return "Deezer".into(); }
    if lower.contains("zunemusic") || lower.contains("mediaplayer") { return "Windows Media Player".into(); }
    if lower.contains("ytmdesktop") || lower.contains("youtube music") { return "YouTube Music".into(); }

    let base = aumid
        .split('!')
        .next()
        .unwrap_or(aumid)
        .rsplit('\\')
        .next()
        .unwrap_or(aumid)
        .trim_end_matches(".exe")
        .trim_end_matches(".EXE");

    // Take last segment of reverse-DNS / package family names cleanly
    let clean = base.split('_').next().unwrap_or(base);
    let clean = clean.rsplit('.').next().unwrap_or(clean);
    if clean.is_empty() {
        "Media App".into()
    } else {
        let mut chars = clean.chars();
        match chars.next() {
            None => "Media App".into(),
            Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        }
    }
}

fn fnv1a_hex(bytes: &[u8]) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{:016x}", hash)
}

fn art_cache_dir() -> PathBuf {
    let mut dir = std::env::temp_dir();
    dir.push("media-island-art");
    let _ = fs::create_dir_all(&dir);
    dir
}

fn process_and_cache_art(
    raw_bytes: &[u8],
    mem_cache: &mut HashMap<String, String>,
) -> (String, String) {
    if raw_bytes.is_empty() {
        return (String::new(), String::new());
    }
    let hash = fnv1a_hex(raw_bytes);
    if let Some(cached) = mem_cache.get(&hash) {
        return (hash, cached.clone());
    }

    let mut path = art_cache_dir();
    path.push(format!("{}.jpg", hash));
    if path.exists() {
        if let Ok(bytes) = fs::read(&path) {
            let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
            let url = format!("data:image/jpeg;base64,{}", b64);
            mem_cache.insert(hash.clone(), url.clone());
            return (hash, url);
        }
    }

    if let Ok(img) = image::load_from_memory(raw_bytes) {
        let resized = if img.width() > 256 || img.height() > 256 {
            img.resize(256, 256, FilterType::Triangle)
        } else {
            img
        };
        let mut out_buf = Cursor::new(Vec::new());
        if resized.to_rgb8().write_to(&mut out_buf, ImageFormat::Jpeg).is_ok() {
            let encoded = out_buf.into_inner();
            let _ = fs::write(&path, &encoded);
            let b64 = base64::engine::general_purpose::STANDARD.encode(&encoded);
            let url = format!("data:image/jpeg;base64,{}", b64);
            if mem_cache.len() > 64 {
                mem_cache.clear();
            }
            mem_cache.insert(hash.clone(), url.clone());
            return (hash, url);
        }
    }

    // Fallback raw if decode fails
    let b64 = base64::engine::general_purpose::STANDARD.encode(raw_bytes);
    let url = format!("data:image/png;base64,{}", b64);
    if mem_cache.len() > 64 {
        mem_cache.clear();
    }
    mem_cache.insert(hash.clone(), url.clone());
    (hash, url)
}

fn read_thumbnail_bytes(props: &windows::Media::Control::GlobalSystemMediaTransportControlsSessionMediaProperties) -> Vec<u8> {
    let Ok(thumb_ref) = props.Thumbnail() else { return Vec::new(); };
    let Ok(op) = thumb_ref.OpenReadAsync() else { return Vec::new(); };
    let Ok(stream) = op.get() else { return Vec::new(); };
    let size = stream.Size().unwrap_or(0);
    if size == 0 || size > 10 * 1024 * 1024 {
        return Vec::new();
    }
    let cap = size as u32;
    let Ok(buf) = Buffer::Create(cap) else { return Vec::new(); };
    let Ok(read_op) = stream.ReadAsync(&buf, cap, InputStreamOptions::None) else { return Vec::new(); };
    let Ok(ibuf) = read_op.get() else { return Vec::new(); };
    let len = ibuf.Length().unwrap_or(0) as usize;
    if len == 0 {
        return Vec::new();
    }
    // Extract bytes safely via DataReader
    let Ok(reader) = windows::Storage::Streams::DataReader::FromBuffer(&ibuf) else {
        return Vec::new();
    };
    let mut out = vec![0u8; len];
    if reader.ReadBytes(&mut out).is_ok() {
        out
    } else {
        Vec::new()
    }
}

fn read_session_dto(
    session: &GlobalSystemMediaTransportControlsSession,
    index: usize,
    art_cache: &mut HashMap<String, String>,
) -> SessionDto {
    let aumid = session
        .SourceAppUserModelId()
        .map(|s| s.to_string_lossy())
        .unwrap_or_else(|_| format!("unknown_{}", index));

    let session_id = format!("{}#{}", aumid, index);
    let app_name = friendly_app_name(&aumid);

    let mut title = String::new();
    let mut artist = String::new();
    let mut album = String::new();
    let mut playback_type = "music".to_string();
    let mut art_hash = String::new();
    let mut art_data_url = String::new();

    if let Ok(op) = session.TryGetMediaPropertiesAsync() {
        if let Ok(props) = op.get() {
            title = props.Title().map(|s| s.to_string_lossy()).unwrap_or_default();
            artist = props.Artist().map(|s| s.to_string_lossy()).unwrap_or_default();
            album = props.AlbumTitle().map(|s| s.to_string_lossy()).unwrap_or_default();
            if let Ok(pt_ref) = props.PlaybackType() {
                if let Ok(pt) = pt_ref.Value() {
                    playback_type = match pt {
                        MediaPlaybackType::Video => "video".into(),
                        MediaPlaybackType::Image => "image".into(),
                        MediaPlaybackType::Music => "music".into(),
                        _ => "unknown".into(),
                    };
                }
            }
            let raw_art = read_thumbnail_bytes(&props);
            if !raw_art.is_empty() {
                let (h, url) = process_and_cache_art(&raw_art, art_cache);
                art_hash = h;
                art_data_url = url;
            }
        }
    }

    let mut status = "closed".to_string();
    let mut playing = false;
    let mut shuffle_active: Option<bool> = None;
    let mut repeat_mode = "none".to_string();
    let mut controls = MediaControlsSupport {
        play: true,
        pause: true,
        next: false,
        prev: false,
        seek: false,
        shuffle: false,
        repeat: false,
    };

    if let Ok(info) = session.GetPlaybackInfo() {
        if let Ok(st) = info.PlaybackStatus() {
            status = match st {
                GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing => {
                    playing = true;
                    "playing".into()
                }
                GlobalSystemMediaTransportControlsSessionPlaybackStatus::Paused => "paused".into(),
                GlobalSystemMediaTransportControlsSessionPlaybackStatus::Stopped => "stopped".into(),
                GlobalSystemMediaTransportControlsSessionPlaybackStatus::Changing => "changing".into(),
                GlobalSystemMediaTransportControlsSessionPlaybackStatus::Opened => "opened".into(),
                _ => "closed".into(),
            };
        }
        if let Ok(sh_ref) = info.IsShuffleActive() {
            if let Ok(sh) = sh_ref.Value() {
                shuffle_active = Some(sh);
            }
        }
        if let Ok(rep_ref) = info.AutoRepeatMode() {
            if let Ok(rep) = rep_ref.Value() {
                repeat_mode = match rep {
                    MediaPlaybackAutoRepeatMode::Track => "track".into(),
                    MediaPlaybackAutoRepeatMode::List => "list".into(),
                    _ => "none".into(),
                };
            }
        }
        if let Ok(c) = info.Controls() {
            controls.play = c.IsPlayEnabled().unwrap_or(true);
            controls.pause = c.IsPauseEnabled().unwrap_or(true);
            controls.next = c.IsNextEnabled().unwrap_or(false);
            controls.prev = c.IsPreviousEnabled().unwrap_or(false);
            controls.seek = c.IsPlaybackPositionEnabled().unwrap_or(false);
            controls.shuffle = c.IsShuffleEnabled().unwrap_or(false);
            controls.repeat = c.IsRepeatEnabled().unwrap_or(false);
        }
    }

    let mut pos_sec = 0.0;
    let mut start_sec = 0.0;
    let mut end_sec = 0.0;
    let mut last_updated_ms = crate::chrono_ms();

    if let Ok(tl) = session.GetTimelineProperties() {
        // TimeSpan.Duration is in 100-nanosecond ticks
        let start_ticks = tl.StartTime().map(|t| t.Duration).unwrap_or(0);
        let end_ticks = tl.EndTime().map(|t| t.Duration).unwrap_or(0);
        let pos_ticks = tl.Position().map(|t| t.Duration).unwrap_or(0);

        start_sec = (start_ticks as f64) / 10_000_000.0;
        end_sec = (end_ticks as f64) / 10_000_000.0;
        pos_sec = (pos_ticks as f64) / 10_000_000.0;

        if let Ok(lu) = tl.LastUpdatedTime() {
            // Windows FILETIME starts Jan 1, 1601; UniversalTime is 100ns ticks since 1601
            const WINDOWS_TO_UNIX_EPOCH_TICKS: i64 = 116_444_736_000_000_000;
            let unix_ticks = lu.UniversalTime - WINDOWS_TO_UNIX_EPOCH_TICKS;
            if unix_ticks > 0 {
                last_updated_ms = (unix_ticks / 10_000) as u64;
            }
        }
    }

    let duration_sec = if end_sec > start_sec {
        end_sec - start_sec
    } else {
        0.0
    };
    let is_live = duration_sec <= 0.5 && (!title.is_empty() || playing);

    SessionDto {
        session_id,
        app_id: aumid,
        app_name,
        title,
        artist,
        album,
        status,
        playing,
        playback_type,
        position_sec: pos_sec.max(0.0),
        duration_sec: duration_sec.max(0.0),
        start_sec: start_sec.max(0.0),
        end_sec: end_sec.max(0.0),
        is_live,
        last_updated_ms,
        art_hash,
        art_data_url,
        shuffle_active,
        repeat_mode,
        controls,
    }
}

fn attach_session_listeners(
    sessions: &[GlobalSystemMediaTransportControlsSession],
    tx: &mpsc::Sender<GsmtcRequest>,
    registered_tokens: &mut Vec<(GlobalSystemMediaTransportControlsSession, i64, i64, i64)>,
) {
    // Clear old registrations first
    for (sess, t1, t2, t3) in registered_tokens.drain(..) {
        let _ = sess.RemoveMediaPropertiesChanged(windows::Foundation::EventRegistrationToken { Value: t1 });
        let _ = sess.RemovePlaybackInfoChanged(windows::Foundation::EventRegistrationToken { Value: t2 });
        let _ = sess.RemoveTimelinePropertiesChanged(windows::Foundation::EventRegistrationToken { Value: t3 });
    }

    for sess in sessions {
        let tx1 = tx.clone();
        let t1 = sess
            .MediaPropertiesChanged(&TypedEventHandler::<
                GlobalSystemMediaTransportControlsSession,
                MediaPropertiesChangedEventArgs,
            >::new(move |_, _| {
                let _ = tx1.send(GsmtcRequest::InternalEvent);
                Ok(())
            }))
            .map(|tok| tok.Value)
            .unwrap_or(0);

        let tx2 = tx.clone();
        let t2 = sess
            .PlaybackInfoChanged(&TypedEventHandler::<
                GlobalSystemMediaTransportControlsSession,
                PlaybackInfoChangedEventArgs,
            >::new(move |_, _| {
                let _ = tx2.send(GsmtcRequest::InternalEvent);
                Ok(())
            }))
            .map(|tok| tok.Value)
            .unwrap_or(0);

        let tx3 = tx.clone();
        let t3 = sess
            .TimelinePropertiesChanged(&TypedEventHandler::<
                GlobalSystemMediaTransportControlsSession,
                TimelinePropertiesChangedEventArgs,
            >::new(move |_, _| {
                let _ = tx3.send(GsmtcRequest::InternalEvent);
                Ok(())
            }))
            .map(|tok| tok.Value)
            .unwrap_or(0);

        registered_tokens.push((sess.clone(), t1, t2, t3));
    }
}

fn collect_sessions(
    manager: &GlobalSystemMediaTransportControlsSessionManager,
    art_cache: &mut HashMap<String, String>,
) -> (Vec<SessionDto>, Vec<GlobalSystemMediaTransportControlsSession>) {
    let mut dtos = Vec::new();
    let mut raw = Vec::new();
    if let Ok(list) = manager.GetSessions() {
        let count = list.Size().unwrap_or(0) as usize;
        for i in 0..count {
            if let Ok(sess) = list.GetAt(i as u32) {
                dtos.push(read_session_dto(&sess, i, art_cache));
                raw.push(sess);
            }
        }
    }
    (dtos, raw)
}

fn execute_media_command(
    manager: &GlobalSystemMediaTransportControlsSessionManager,
    raw_sessions: &[GlobalSystemMediaTransportControlsSession],
    target_session_id: Option<&str>,
    cmd: &str,
    value: Option<&Value>,
) -> bool {
    let mut target: Option<GlobalSystemMediaTransportControlsSession> = None;

    if let Some(sid) = target_session_id {
        for (i, sess) in raw_sessions.iter().enumerate() {
            let aumid = sess.SourceAppUserModelId().map(|s| s.to_string_lossy()).unwrap_or_default();
            if format!("{}#{}", aumid, i) == sid || aumid == sid {
                target = Some(sess.clone());
                break;
            }
        }
    }

    if target.is_none() {
        target = manager.GetCurrentSession().ok();
    }
    if target.is_none() {
        target = raw_sessions.first().cloned();
    }

    if let Some(sess) = target {
        let ok = match cmd {
            "play" => sess.TryPlayAsync().ok().and_then(|o| o.get().ok()).unwrap_or(false),
            "pause" => sess.TryPauseAsync().ok().and_then(|o| o.get().ok()).unwrap_or(false),
            "playpause" | "toggle" => sess
                .TryTogglePlayPauseAsync()
                .ok()
                .and_then(|o| o.get().ok())
                .unwrap_or(false),
            "next" => sess
                .TrySkipNextAsync()
                .ok()
                .and_then(|o| o.get().ok())
                .unwrap_or(false),
            "prev" | "previous" => sess
                .TrySkipPreviousAsync()
                .ok()
                .and_then(|o| o.get().ok())
                .unwrap_or(false),
            "stop" => sess
                .TryStopAsync()
                .ok()
                .and_then(|o| o.get().ok())
                .unwrap_or(false),
            "seek" => {
                let sec = value.and_then(|v| v.as_f64()).unwrap_or(0.0).max(0.0);
                let ticks = (sec * 10_000_000.0) as i64;
                sess.TryChangePlaybackPositionAsync(ticks)
                    .ok()
                    .and_then(|o| o.get().ok())
                    .unwrap_or(false)
            }
            "shuffle" => {
                let active = value.and_then(|v| v.as_bool()).unwrap_or(true);
                sess.TryChangeShuffleActiveAsync(active)
                    .ok()
                    .and_then(|o| o.get().ok())
                    .unwrap_or(false)
            }
            "repeat" => {
                let mode_str = value.and_then(|v| v.as_str()).unwrap_or("none");
                let mode = match mode_str {
                    "track" => MediaPlaybackAutoRepeatMode::Track,
                    "list" => MediaPlaybackAutoRepeatMode::List,
                    _ => MediaPlaybackAutoRepeatMode::None,
                };
                sess.TryChangeAutoRepeatModeAsync(mode)
                    .ok()
                    .and_then(|o| o.get().ok())
                    .unwrap_or(false)
            }
            _ => false,
        };
        if ok {
            return true;
        }
    }

    // Fallback to hardware media key / Spotify WM_APPCOMMAND if GSMTC session didn't accept
    match cmd {
        "playpause" | "toggle" | "play" | "pause" => {
            if !send_spotify_app_command(14) {
                press_media_key(0xB3);
            }
            true
        }
        "next" => {
            if !send_spotify_app_command(11) {
                press_media_key(0xB0);
            }
            true
        }
        "prev" | "previous" => {
            if !send_spotify_app_command(12) {
                press_media_key(0xB1);
            }
            true
        }
        "stop" => {
            if !send_spotify_app_command(13) {
                press_media_key(0xB2);
            }
            true
        }
        _ => false,
    }
}

pub fn oneshot_sessions() -> Value {
    unsafe {
        let _ = RoInitialize(RO_INIT_MULTITHREADED);
    }
    let Ok(op) = GlobalSystemMediaTransportControlsSessionManager::RequestAsync() else {
        return serde_json::json!({ "ok": false, "sessions": [] });
    };
    let Ok(manager) = op.get() else {
        return serde_json::json!({ "ok": false, "sessions": [] });
    };
    let mut cache = HashMap::new();
    let (dtos, _) = collect_sessions(&manager, &mut cache);
    serde_json::json!({ "ok": true, "sessions": dtos })
}

pub fn start_gsmtc(emitter: Emitter) -> mpsc::Sender<GsmtcRequest> {
    let (tx, rx) = mpsc::channel::<GsmtcRequest>();
    let tx_worker = tx.clone();

    std::thread::spawn(move || {
        unsafe {
            let _ = RoInitialize(RO_INIT_MULTITHREADED);
        }

        let manager = match GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
            .and_then(|op| op.get())
        {
            Ok(m) => m,
            Err(e) => {
                emitter.emit(&serde_json::json!({
                    "type": "error",
                    "scope": "gsmtc_init",
                    "message": format!("GSMTC unavailable: {:?}", e)
                }));
                return;
            }
        };

        let tx_sessions = tx_worker.clone();
        let _sessions_token = manager.SessionsChanged(&TypedEventHandler::<
            GlobalSystemMediaTransportControlsSessionManager,
            SessionsChangedEventArgs,
        >::new(move |_, _| {
            let _ = tx_sessions.send(GsmtcRequest::InternalEvent);
            Ok(())
        }));

        let mut art_cache: HashMap<String, String> = HashMap::new();
        let mut registered_tokens = Vec::new();

        // Initial snapshot
        let (mut dtos, mut raw_sessions) = collect_sessions(&manager, &mut art_cache);
        attach_session_listeners(&raw_sessions, &tx_worker, &mut registered_tokens);
        let mut last_sig = String::new();
        let emit_if_changed = |dtos: &[SessionDto], last_sig: &mut String, force: bool, req_id: Option<String>| {
            let sig = serde_json::to_string(dtos).unwrap_or_default();
            if force || sig != *last_sig {
                *last_sig = sig;
                emitter.emit(&serde_json::json!({
                    "type": "media_sessions",
                    "id": req_id,
                    "sessions": dtos,
                    "ts": crate::chrono_ms()
                }));
            }
        };
        emit_if_changed(&dtos, &mut last_sig, true, None);

        // Coalesce burst WinRT events inside a 60ms debounce window
        loop {
            match rx.recv_timeout(Duration::from_millis(5000)) {
                Ok(req) => {
                    let mut force_emit = false;
                    let mut reply_id = None;
                    let mut needs_refresh;

                    match req {
                        GsmtcRequest::Refresh(id) => {
                            force_emit = true;
                            reply_id = id;
                            needs_refresh = true;
                        }
                        GsmtcRequest::InternalEvent => {
                            needs_refresh = true;
                        }
                        GsmtcRequest::Command { id, session_id, cmd, value } => {
                            let ok = execute_media_command(&manager, &raw_sessions, session_id.as_deref(), &cmd, value.as_ref());
                            emitter.emit(&serde_json::json!({
                                "type": "ack",
                                "id": id,
                                "cmd": format!("media:{}", cmd),
                                "ok": ok
                            }));
                            needs_refresh = true;
                        }
                    }

                    // Drain queued burst events briefly before snapshotting
                    std::thread::sleep(Duration::from_millis(45));
                    while let Ok(extra) = rx.try_recv() {
                        match extra {
                            GsmtcRequest::Refresh(id) => {
                                force_emit = true;
                                reply_id = id;
                                needs_refresh = true;
                            }
                            GsmtcRequest::InternalEvent => {
                                needs_refresh = true;
                            }
                            GsmtcRequest::Command { id, session_id, cmd, value } => {
                                let ok = execute_media_command(&manager, &raw_sessions, session_id.as_deref(), &cmd, value.as_ref());
                                emitter.emit(&serde_json::json!({
                                    "type": "ack",
                                    "id": id,
                                    "cmd": format!("media:{}", cmd),
                                    "ok": ok
                                }));
                                needs_refresh = true;
                            }
                        }
                    }

                    if needs_refresh {
                        let (new_dtos, new_raw) = collect_sessions(&manager, &mut art_cache);
                        if new_raw.len() != raw_sessions.len() || force_emit {
                            attach_session_listeners(&new_raw, &tx_worker, &mut registered_tokens);
                        } else {
                            // Re-attach if AUMID order shifted
                            let old_ids: Vec<String> = dtos.iter().map(|d| d.app_id.clone()).collect();
                            let new_ids: Vec<String> = new_dtos.iter().map(|d| d.app_id.clone()).collect();
                            if old_ids != new_ids {
                                attach_session_listeners(&new_raw, &tx_worker, &mut registered_tokens);
                            }
                        }
                        dtos = new_dtos;
                        raw_sessions = new_raw;
                        emit_if_changed(&dtos, &mut last_sig, force_emit, reply_id);
                    }
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    // Low-overhead safety reconcile every 5s in case an event was missed
                    let (new_dtos, new_raw) = collect_sessions(&manager, &mut art_cache);
                    if new_raw.len() != raw_sessions.len() {
                        attach_session_listeners(&new_raw, &tx_worker, &mut registered_tokens);
                    }
                    dtos = new_dtos;
                    raw_sessions = new_raw;
                    emit_if_changed(&dtos, &mut last_sig, false, None);
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        }
    });

    tx
}
