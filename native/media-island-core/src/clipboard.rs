use std::io::Cursor;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::Duration;

use base64::Engine;
use image::{ImageBuffer, ImageFormat, Rgba};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{HANDLE, HGLOBAL, HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::Graphics::Gdi::BITMAPINFOHEADER;
use windows::Win32::System::DataExchange::{
    AddClipboardFormatListener, CloseClipboard, EmptyClipboard, GetClipboardData,
    GetClipboardSequenceNumber, IsClipboardFormatAvailable, OpenClipboard,
    RegisterClipboardFormatW, SetClipboardData,
};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE};
use windows::Win32::UI::Shell::{DragQueryFileW, HDROP};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW,
    TranslateMessage, HWND_MESSAGE, MSG, WM_CLIPBOARDUPDATE, WNDCLASSW,
};

use crate::Emitter;

const CF_UNICODETEXT_ID: u32 = 13;
const CF_HDROP_ID: u32 = 15;
const CF_DIB_ID: u32 = 8;
const MAX_IMAGE_BYTES: usize = 5 * 1024 * 1024;

static WATCHER_ENABLED: AtomicBool = AtomicBool::new(true);
static SUPPRESS_NEXT_SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

pub fn set_clipboard_watcher_enabled(enabled: bool) {
    WATCHER_ENABLED.store(enabled, Ordering::Relaxed);
}

pub fn set_clipboard_text(text: &str) -> bool {
    let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
    let byte_len = wide.len() * 2;
    unsafe {
        if OpenClipboard(HWND::default()).is_err() {
            return false;
        }
        let _ = EmptyClipboard();
        let Ok(hmem) = GlobalAlloc(GMEM_MOVEABLE, byte_len) else {
            let _ = CloseClipboard();
            return false;
        };
        let ptr = GlobalLock(hmem) as *mut u16;
        if ptr.is_null() {
            let _ = CloseClipboard();
            return false;
        }
        std::ptr::copy_nonoverlapping(wide.as_ptr(), ptr, wide.len());
        let _ = GlobalUnlock(hmem);
        let ok = SetClipboardData(CF_UNICODETEXT_ID, HANDLE(hmem.0)).is_ok();
        let _ = CloseClipboard();
        if ok {
            SUPPRESS_NEXT_SEQ.store(GetClipboardSequenceNumber(), Ordering::Relaxed);
        }
        ok
    }
}

fn should_ignore_for_privacy() -> bool {
    unsafe {
        let excl_name: Vec<u16> = "ExcludeClipboardContentFromMonitorProcessing\0"
            .encode_utf16()
            .collect();
        let cf_excl = RegisterClipboardFormatW(PCWSTR(excl_name.as_ptr()));
        if cf_excl != 0 && IsClipboardFormatAvailable(cf_excl).is_ok() {
            return true;
        }

        let viewer_ignore: Vec<u16> = "CF_CLIPBOARD_VIEWER_IGNORE\0".encode_utf16().collect();
        let cf_viewer = RegisterClipboardFormatW(PCWSTR(viewer_ignore.as_ptr()));
        if cf_viewer != 0 && IsClipboardFormatAvailable(cf_viewer).is_ok() {
            return true;
        }

        let hist_name: Vec<u16> = "CanIncludeInClipboardHistory\0".encode_utf16().collect();
        let cf_hist = RegisterClipboardFormatW(PCWSTR(hist_name.as_ptr()));
        if cf_hist != 0 && IsClipboardFormatAvailable(cf_hist).is_ok() {
            if let Ok(h) = GetClipboardData(cf_hist) {
                let hglob = HGLOBAL(h.0);
                let sz = GlobalSize(hglob);
                if sz >= 4 {
                    let ptr = GlobalLock(hglob) as *const u32;
                    if !ptr.is_null() {
                        let allowed = *ptr;
                        let _ = GlobalUnlock(hglob);
                        if allowed == 0 {
                            return true;
                        }
                    }
                }
            }
        }
    }
    false
}

fn read_clipboard_payload() -> Option<serde_json::Value> {
    unsafe {
        if OpenClipboard(HWND::default()).is_err() {
            return None;
        }
        if should_ignore_for_privacy() {
            let _ = CloseClipboard();
            return None;
        }

        // 1. Files (CF_HDROP)
        if IsClipboardFormatAvailable(CF_HDROP_ID).is_ok() {
            if let Ok(h) = GetClipboardData(CF_HDROP_ID) {
                let hdrop = HDROP(h.0);
                let count = DragQueryFileW(hdrop, u32::MAX, None);
                let mut paths = Vec::new();
                for i in 0..count.min(100) {
                    let needed = DragQueryFileW(hdrop, i, None);
                    if needed > 0 {
                        let mut buf = vec![0u16; (needed + 1) as usize];
                        let len = DragQueryFileW(hdrop, i, Some(&mut buf));
                        if len > 0 {
                            paths.push(String::from_utf16_lossy(&buf[..len as usize]));
                        }
                    }
                }
                let _ = CloseClipboard();
                if !paths.is_empty() {
                    return Some(serde_json::json!({
                        "type": "clipboard",
                        "kind": "files",
                        "files": paths,
                        "ts": crate::chrono_ms()
                    }));
                }
                return None;
            }
        }

        // 2. Text / Link (CF_UNICODETEXT)
        if IsClipboardFormatAvailable(CF_UNICODETEXT_ID).is_ok() {
            if let Ok(h) = GetClipboardData(CF_UNICODETEXT_ID) {
                let hglob = HGLOBAL(h.0);
                let sz = GlobalSize(hglob);
                let ptr = GlobalLock(hglob) as *const u16;
                if !ptr.is_null() && sz >= 2 {
                    let max_chars = (sz / 2).min(256 * 1024);
                    let slice = std::slice::from_raw_parts(ptr, max_chars);
                    let end = slice.iter().position(|&c| c == 0).unwrap_or(slice.len());
                    let text = String::from_utf16_lossy(&slice[..end]);
                    let _ = GlobalUnlock(hglob);
                    let _ = CloseClipboard();
                    if text.trim().is_empty() {
                        return None;
                    }
                    let is_link = text.trim_start().starts_with("http://")
                        || text.trim_start().starts_with("https://");
                    return Some(serde_json::json!({
                        "type": "clipboard",
                        "kind": if is_link { "link" } else { "text" },
                        "text": text,
                        "ts": crate::chrono_ms()
                    }));
                }
                if !ptr.is_null() {
                    let _ = GlobalUnlock(hglob);
                }
            }
        }

        // 3. Image (CF_DIB) capped at 5 MB
        if IsClipboardFormatAvailable(CF_DIB_ID).is_ok() {
            if let Ok(h) = GetClipboardData(CF_DIB_ID) {
                let hglob = HGLOBAL(h.0);
                let sz = GlobalSize(hglob);
                let ptr = GlobalLock(hglob) as *const u8;
                if !ptr.is_null() && sz >= std::mem::size_of::<BITMAPINFOHEADER>() && sz <= 32 * 1024 * 1024 {
                    let hdr = *(ptr as *const BITMAPINFOHEADER);
                    let w = hdr.biWidth;
                    let h_abs = hdr.biHeight.unsigned_abs();
                    let top_down = hdr.biHeight < 0;
                    if w > 0 && h_abs > 0 && w <= 4096 && h_abs <= 4096 && (hdr.biBitCount == 24 || hdr.biBitCount == 32) {
                        let bpp = (hdr.biBitCount / 8) as usize;
                        let stride = ((w as usize * bpp + 3) / 4) * 4;
                        let offset = hdr.biSize as usize + (hdr.biClrUsed as usize) * 4;
                        if offset + stride * (h_abs as usize) <= sz {
                            let pixels = std::slice::from_raw_parts(ptr.add(offset), stride * (h_abs as usize));
                            let mut rgba = ImageBuffer::<Rgba<u8>, Vec<u8>>::new(w as u32, h_abs);
                            for y in 0..(h_abs as usize) {
                                let src_y = if top_down { y } else { (h_abs as usize) - 1 - y };
                                let row = &pixels[src_y * stride..src_y * stride + (w as usize * bpp)];
                                for x in 0..(w as usize) {
                                    let b = row[x * bpp];
                                    let g = row[x * bpp + 1];
                                    let r = row[x * bpp + 2];
                                    let a = if bpp == 4 { row[x * bpp + 3] } else { 255 };
                                    rgba.put_pixel(x as u32, y as u32, Rgba([r, g, b, if a == 0 && bpp == 4 { 255 } else { a }]));
                                }
                            }
                            let _ = GlobalUnlock(hglob);
                            let _ = CloseClipboard();
                            let mut png_buf = Cursor::new(Vec::new());
                            if rgba.write_to(&mut png_buf, ImageFormat::Png).is_ok() {
                                let bytes = png_buf.into_inner();
                                if bytes.len() <= MAX_IMAGE_BYTES {
                                    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
                                    return Some(serde_json::json!({
                                        "type": "clipboard",
                                        "kind": "image",
                                        "dataUrl": format!("data:image/png;base64,{}", b64),
                                        "width": w,
                                        "height": h_abs,
                                        "bytes": bytes.len(),
                                        "ts": crate::chrono_ms()
                                    }));
                                }
                            }
                            return None;
                        }
                    }
                    let _ = GlobalUnlock(hglob);
                }
            }
        }

        let _ = CloseClipboard();
        None
    }
}

static CLIP_TX: std::sync::Mutex<Option<mpsc::Sender<()>>> = std::sync::Mutex::new(None);

unsafe extern "system" fn clip_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    if msg == WM_CLIPBOARDUPDATE {
        if let Ok(guard) = CLIP_TX.lock() {
            if let Some(ref tx) = *guard {
                let _ = tx.send(());
            }
        }
        return LRESULT(0);
    }
    DefWindowProcW(hwnd, msg, wparam, lparam)
}

pub fn start_clipboard_watcher(emitter: Emitter) {
    let (tx, rx) = mpsc::channel::<()>();
    if let Ok(mut guard) = CLIP_TX.lock() {
        *guard = Some(tx);
    }

    // Worker thread reads clipboard safely with retry if briefly locked by another app
    std::thread::spawn(move || {
        let mut last_seq = 0u32;
        while rx.recv().is_ok() {
            if !WATCHER_ENABLED.load(Ordering::Relaxed) {
                continue;
            }
            // Drain burst updates
            std::thread::sleep(Duration::from_millis(60));
            while rx.try_recv().is_ok() {}

            let seq = unsafe { GetClipboardSequenceNumber() };
            if seq == last_seq {
                continue;
            }
            last_seq = seq;

            let suppressed = SUPPRESS_NEXT_SEQ.load(Ordering::Relaxed);
            if suppressed != 0 && seq == suppressed {
                SUPPRESS_NEXT_SEQ.store(0, Ordering::Relaxed);
                continue;
            }

            // Try up to 3 times if clipboard is locked by source app
            for attempt in 0..3 {
                if let Some(payload) = read_clipboard_payload() {
                    emitter.emit(&payload);
                    break;
                }
                if attempt < 2 {
                    std::thread::sleep(Duration::from_millis(40));
                }
            }
        }
    });

    // Dedicated message-only Win32 window thread
    std::thread::spawn(move || unsafe {
        let class_name: Vec<u16> = "MediaIslandClipWatch\0".encode_utf16().collect();
        let wc = WNDCLASSW {
            lpfnWndProc: Some(clip_wnd_proc),
            lpszClassName: PCWSTR(class_name.as_ptr()),
            ..Default::default()
        };
        RegisterClassW(&wc);
        let hwnd = CreateWindowExW(
            Default::default(),
            PCWSTR(class_name.as_ptr()),
            PCWSTR(class_name.as_ptr()),
            Default::default(),
            0,
            0,
            0,
            0,
            HWND_MESSAGE,
            None,
            None,
            None,
        );
        if let Ok(h) = hwnd {
            let _ = AddClipboardFormatListener(h);
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
    });
}
