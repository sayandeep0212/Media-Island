use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use windows::core::{GUID, HRESULT, PCWSTR};
use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
use windows::Win32::Foundation::{BOOL, FILETIME, HWND, LPARAM, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{
    eConsole, eMultimedia, eCommunications, eRender, IMMDeviceEnumerator, MMDeviceEnumerator,
    DEVICE_STATE_ACTIVE, ERole,
};
use windows::Win32::NetworkManagement::IpHelper::{FreeMibTable, GetIfTable2, MIB_IF_ROW2, MIB_IF_TABLE2};
use windows::Win32::NetworkManagement::WiFi::{
    WlanCloseHandle, WlanEnumInterfaces, WlanFreeMemory, WlanOpenHandle, WlanQueryInterface,
    wlan_intf_opcode_current_connection, WLAN_CONNECTION_ATTRIBUTES,
};
use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
use windows::Win32::System::Com::StructuredStorage::PropVariantToStringAlloc;
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED, STGM_READ,
};
use windows::Win32::System::Power::GetSystemPowerStatus;
use windows::Win32::System::ProcessStatus::GetProcessImageFileNameW;
use windows::Win32::System::SystemInformation::{
    GlobalMemoryStatusEx, MEMORYSTATUSEX,
};
use windows::Win32::System::Threading::{
    GetSystemTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    keybd_event, GetLastInputInfo, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, LASTINPUTINFO,
};
use windows::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_BUSY, QUNS_RUNNING_D3D_FULL_SCREEN, QUNS_PRESENTATION_MODE};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetForegroundWindow, GetWindowRect, GetWindowTextW, GetWindowThreadProcessId,
    IsWindowVisible, SendMessageW, WM_APPCOMMAND,
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceDto {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemStatusDto {
    pub volume: i32,
    pub muted: bool,
    pub brightness: i32,
    pub cpu_pct: f32,
    pub ram_pct: f32,
    pub ram_used_gb: f32,
    pub ram_total_gb: f32,
    pub disk_pct: f32,
    pub disk_used_gb: f32,
    pub disk_total_gb: f32,
    pub net_down_bps: u64,
    pub net_up_bps: u64,
    pub net_link_mbps: u64,
    pub net_type: String,
    pub net_ssid: String,
    pub battery_pct: i32,
    pub plugged_in: bool,
    pub has_battery: bool,
    pub battery_seconds_remaining: i32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityStateDto {
    pub foreground_app: String,
    pub foreground_title: String,
    pub idle_ms: u32,
    pub is_fullscreen: bool,
}

static PREV_CPU: Mutex<Option<(u64, u64, u64, Instant, f32)>> = Mutex::new(None);
static PREV_NET: Mutex<Option<(u64, u64, Instant, u64, u64)>> = Mutex::new(None);
static WLAN_SSID_CACHE: Mutex<Option<(String, Instant)>> = Mutex::new(None);
static BRIGHTNESS_CACHE: Mutex<Option<(i32, Instant)>> = Mutex::new(None);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceLocationDto {
    pub latitude: f64,
    pub longitude: f64,
    pub city: String,
    pub country: String,
}

fn filetime_to_u64(ft: FILETIME) -> u64 {
    ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64)
}

pub fn get_cpu_usage_pct() -> f32 {
    unsafe {
        let read_times = || -> Option<(u64, u64, u64)> {
            let mut idle = FILETIME::default();
            let mut kernel = FILETIME::default();
            let mut user = FILETIME::default();
            if GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)).is_err() {
                return None;
            }
            Some((
                filetime_to_u64(idle),
                filetime_to_u64(kernel),
                filetime_to_u64(user),
            ))
        };

        let mut prev = PREV_CPU.lock().unwrap();
        if let Some((_, _, _, at, last_pct)) = *prev {
            if at.elapsed() < Duration::from_millis(800) {
                return last_pct;
            }
        } else if let Some(first) = read_times() {
            *prev = Some((first.0, first.1, first.2, Instant::now(), 0.0));
            drop(prev);
            std::thread::sleep(Duration::from_millis(90));
            prev = PREV_CPU.lock().unwrap();
        }

        let Some((i, k, u)) = read_times() else {
            return 0.0;
        };
        let pct = if let Some((pi, pk, pu, _, _)) = *prev {
            let di = i.saturating_sub(pi);
            let dk = k.saturating_sub(pk);
            let du = u.saturating_sub(pu);
            let total = dk + du;
            if total > 0 {
                let busy = total.saturating_sub(di);
                ((busy as f64 / total as f64) * 100.0).clamp(0.0, 100.0) as f32
            } else {
                0.0
            }
        } else {
            0.0
        };
        let rounded = (pct * 10.0).round() / 10.0;
        *prev = Some((i, k, u, Instant::now(), rounded));
        rounded
    }
}

pub fn get_master_volume_and_mute() -> (i32, bool) {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let Ok(enumerator): windows::core::Result<IMMDeviceEnumerator> =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
        else {
            return (-1, false);
        };
        let Ok(dev) = enumerator.GetDefaultAudioEndpoint(eRender, eConsole) else {
            return (-1, false);
        };
        let Ok(vol): windows::core::Result<IAudioEndpointVolume> = dev.Activate(CLSCTX_ALL, None)
        else {
            return (-1, false);
        };
        let scalar = vol.GetMasterVolumeLevelScalar().unwrap_or(0.5);
        let muted = vol.GetMute().map(|b| b.as_bool()).unwrap_or(false);
        ((scalar * 100.0).round() as i32, muted)
    }
}

pub fn set_master_volume(level: i32) -> i32 {
    let clamped = level.clamp(0, 100);
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        if let Ok(enumerator) = CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL) {
            if let Ok(dev) = enumerator.GetDefaultAudioEndpoint(eRender, eConsole) {
                if let Ok(vol) = dev.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None) {
                    let _ = vol.SetMasterVolumeLevelScalar(clamped as f32 / 100.0, std::ptr::null());
                }
            }
        }
    }
    clamped
}

pub fn set_master_mute(muted: bool) -> bool {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        if let Ok(enumerator) = CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL) {
            if let Ok(dev) = enumerator.GetDefaultAudioEndpoint(eRender, eConsole) {
                if let Ok(vol) = dev.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None) {
                    let _ = vol.SetMute(muted, std::ptr::null());
                    return muted;
                }
            }
        }
    }
    muted
}

pub fn get_brightness_cached(force: bool) -> i32 {
    if !force {
        if let Ok(guard) = BRIGHTNESS_CACHE.lock() {
            if let Some((val, at)) = *guard {
                if at.elapsed() < Duration::from_secs(30) {
                    return val;
                }
            }
        }
    }
    // Lightweight WMI query only when explicitly requested / stale
    let output = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty CurrentBrightness)",
        ])
        .output();
    let val = match output {
        Ok(o) => String::from_utf8_lossy(&o.stdout).trim().parse::<i32>().unwrap_or(-1),
        Err(_) => -1,
    };
    if let Ok(mut guard) = BRIGHTNESS_CACHE.lock() {
        *guard = Some((val, Instant::now()));
    }
    val
}

pub fn set_brightness(level: i32) -> i32 {
    let clamped = level.clamp(0, 100);
    let _ = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            &format!("(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods -ErrorAction SilentlyContinue).WmiSetBrightness(1, {})", clamped),
        ])
        .output();
    if let Ok(mut guard) = BRIGHTNESS_CACHE.lock() {
        *guard = Some((clamped, Instant::now()));
    }
    clamped
}

fn get_disk_usage() -> (f32, f32, f32) {
    let root: Vec<u16> = "C:\\\0".encode_utf16().collect();
    let mut avail = 0u64;
    let mut total = 0u64;
    let mut free = 0u64;
    unsafe {
        if GetDiskFreeSpaceExW(
            PCWSTR(root.as_ptr()),
            Some(&mut avail),
            Some(&mut total),
            Some(&mut free),
        )
        .is_ok()
            && total > 0
        {
            let total_gb = total as f64 / (1024.0 * 1024.0 * 1024.0);
            let used_gb = (total.saturating_sub(free)) as f64 / (1024.0 * 1024.0 * 1024.0);
            let pct = (used_gb / total_gb * 100.0).clamp(0.0, 100.0);
            return (
                (pct as f32 * 10.0).round() / 10.0,
                (used_gb as f32 * 10.0).round() / 10.0,
                (total_gb as f32 * 10.0).round() / 10.0,
            );
        }
    }
    (0.0, 0.0, 0.0)
}

fn get_wifi_ssid_cached() -> String {
    if let Ok(guard) = WLAN_SSID_CACHE.lock() {
        if let Some((ref cached, at)) = *guard {
            if at.elapsed() < Duration::from_secs(6) {
                return cached.clone();
            }
        }
    }
    let fresh = get_wifi_ssid();
    if let Ok(mut guard) = WLAN_SSID_CACHE.lock() {
        *guard = Some((fresh.clone(), Instant::now()));
    }
    fresh
}

fn get_wifi_ssid() -> String {
    unsafe {
        let mut neg_ver = 0u32;
        let mut handle = windows::Win32::Foundation::HANDLE::default();
        if WlanOpenHandle(2, None, &mut neg_ver, &mut handle) != 0 {
            return String::new();
        }
        let mut list_ptr: *mut windows::Win32::NetworkManagement::WiFi::WLAN_INTERFACE_INFO_LIST =
            std::ptr::null_mut();
        let mut ssid_str = String::new();
        if WlanEnumInterfaces(handle, None, &mut list_ptr) == 0 && !list_ptr.is_null() {
            let count = (*list_ptr).dwNumberOfItems;
            let items = std::slice::from_raw_parts((*list_ptr).InterfaceInfo.as_ptr(), count as usize);
            for iface in items {
                let mut data_size = 0u32;
                let mut data_ptr: *mut core::ffi::c_void = std::ptr::null_mut();
                if WlanQueryInterface(
                    handle,
                    &iface.InterfaceGuid,
                    wlan_intf_opcode_current_connection,
                    None,
                    &mut data_size,
                    &mut data_ptr,
                    None,
                ) == 0
                    && !data_ptr.is_null()
                {
                    let attrs = &*(data_ptr as *const WLAN_CONNECTION_ATTRIBUTES);
                    let dot11 = attrs.wlanAssociationAttributes.dot11Ssid;
                    let len = (dot11.uSSIDLength as usize).min(32);
                    if len > 0 {
                        ssid_str = String::from_utf8_lossy(&dot11.ucSSID[..len]).to_string();
                    }
                    WlanFreeMemory(data_ptr);
                    if !ssid_str.is_empty() {
                        break;
                    }
                }
            }
            WlanFreeMemory(list_ptr as *const _);
        }
        let _ = WlanCloseHandle(handle, None);
        ssid_str
    }
}

fn utf16_array_to_string(slice: &[u16]) -> String {
    let end = slice.iter().position(|&c| c == 0).unwrap_or(slice.len());
    String::from_utf16_lossy(&slice[..end]).trim().to_string()
}

fn is_virtual_adapter(desc: &str, alias: &str) -> bool {
    let combined = format!("{} {}", desc, alias).to_lowercase();
    combined.contains("virtual")
        || combined.contains("vmware")
        || combined.contains("vbox")
        || combined.contains("hyper-v")
        || combined.contains("vethernet")
        || combined.contains("loopback")
        || combined.contains("teredo")
        || combined.contains("tap-")
        || combined.contains("tun")
        || combined.contains("wintun")
        || combined.contains("bluetooth")
}

fn get_network_stats() -> (u64, u64, u64, String, String) {
    let ssid = get_wifi_ssid_cached();
    let mut rx_total = 0u64;
    let mut tx_total = 0u64;
    let mut wifi_link_mbps = 0u64;
    let mut eth_link_mbps = 0u64;
    let mut wifi_rx = 0u64;
    let mut wifi_tx = 0u64;

    unsafe {
        let mut table_ptr: *mut MIB_IF_TABLE2 = std::ptr::null_mut();
        if GetIfTable2(&mut table_ptr).is_ok() && !table_ptr.is_null() {
            let num = (*table_ptr).NumEntries as usize;
            let rows: &[MIB_IF_ROW2] =
                std::slice::from_raw_parts((*table_ptr).Table.as_ptr(), num);
            for row in rows {
                if row.OperStatus.0 != 1 || row.Type == 24 || row.Type == 131 {
                    continue;
                }
                let is_hw = (row.InterfaceAndOperStatusFlags._bitfield & 0x1) != 0;
                if !is_hw {
                    continue;
                }
                let desc = utf16_array_to_string(&row.Description);
                let alias = utf16_array_to_string(&row.Alias);
                if is_virtual_adapter(&desc, &alias) {
                    continue;
                }

                let mbps = row.ReceiveLinkSpeed / 1_000_000;
                if row.Type == 71 {
                    wifi_rx = wifi_rx.saturating_add(row.InOctets);
                    wifi_tx = wifi_tx.saturating_add(row.OutOctets);
                    if mbps > wifi_link_mbps {
                        wifi_link_mbps = mbps;
                    }
                } else if row.Type == 6 && mbps > eth_link_mbps {
                    eth_link_mbps = mbps;
                }

                rx_total = rx_total.saturating_add(row.InOctets);
                tx_total = tx_total.saturating_add(row.OutOctets);
            }
            FreeMibTable(table_ptr as *const _);
        }
    }

    let (net_type, link_mbps, sample_rx, sample_tx) = if !ssid.is_empty() || wifi_link_mbps > 0 {
        ("Wi-Fi".to_string(), wifi_link_mbps, wifi_rx.max(rx_total), wifi_tx.max(tx_total))
    } else if eth_link_mbps > 0 {
        ("Ethernet".to_string(), eth_link_mbps, rx_total, tx_total)
    } else if rx_total > 0 {
        ("Network".to_string(), 0, rx_total, tx_total)
    } else {
        ("Offline".to_string(), 0, 0, 0)
    };

    let mut prev = PREV_NET.lock().unwrap();
    let (down_bps, up_bps) = if let Some((prx, ptx, pat, last_down, last_up)) = *prev {
        let elapsed = pat.elapsed();
        if elapsed < Duration::from_millis(800) {
            (last_down, last_up)
        } else {
            let secs = elapsed.as_secs_f64().max(0.8);
            let down = ((sample_rx.saturating_sub(prx)) as f64 / secs) as u64;
            let up = ((sample_tx.saturating_sub(ptx)) as f64 / secs) as u64;
            *prev = Some((sample_rx, sample_tx, Instant::now(), down, up));
            (down, up)
        }
    } else {
        *prev = Some((sample_rx, sample_tx, Instant::now(), 0, 0));
        (0, 0)
    };

    (down_bps, up_bps, link_mbps, net_type, ssid)
}

pub fn collect_system_status(force_brightness: bool) -> SystemStatusDto {
    let (volume, muted) = get_master_volume_and_mute();
    let brightness = get_brightness_cached(force_brightness);
    let cpu_pct = get_cpu_usage_pct();
    let (disk_pct, disk_used_gb, disk_total_gb) = get_disk_usage();
    let (net_down_bps, net_up_bps, net_link_mbps, net_type, net_ssid) = get_network_stats();

    let mut mem = MEMORYSTATUSEX {
        dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    let (ram_pct, ram_used_gb, ram_total_gb) = unsafe {
        if GlobalMemoryStatusEx(&mut mem).is_ok() && mem.ullTotalPhys > 0 {
            let total = mem.ullTotalPhys as f64 / (1024.0 * 1024.0 * 1024.0);
            let avail = mem.ullAvailPhys as f64 / (1024.0 * 1024.0 * 1024.0);
            let used = (total - avail).max(0.0);
            (
                mem.dwMemoryLoad as f32,
                (used as f32 * 10.0).round() / 10.0,
                (total as f32 * 10.0).round() / 10.0,
            )
        } else {
            (0.0, 0.0, 0.0)
        }
    };

    let mut power = windows::Win32::System::Power::SYSTEM_POWER_STATUS::default();
    let (battery_pct, plugged_in, has_battery, battery_seconds_remaining) = unsafe {
        if GetSystemPowerStatus(&mut power).is_ok() {
            let no_bat = (power.BatteryFlag & 128) != 0 || power.BatteryLifePercent == 255;
            (
                if no_bat { -1 } else { power.BatteryLifePercent as i32 },
                power.ACLineStatus == 1,
                !no_bat,
                if power.BatteryLifeTime == u32::MAX { -1 } else { power.BatteryLifeTime as i32 },
            )
        } else {
            (-1, true, false, -1)
        }
    };

    SystemStatusDto {
        volume,
        muted,
        brightness,
        cpu_pct,
        ram_pct,
        ram_used_gb,
        ram_total_gb,
        disk_pct,
        disk_used_gb,
        disk_total_gb,
        net_down_bps,
        net_up_bps,
        net_link_mbps,
        net_type,
        net_ssid,
        battery_pct,
        plugged_in,
        has_battery,
        battery_seconds_remaining,
    }
}

pub fn list_audio_output_devices() -> Vec<AudioDeviceDto> {
    let mut result = Vec::new();
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let Ok(enumerator): windows::core::Result<IMMDeviceEnumerator> =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
        else {
            return result;
        };
        let default_id = enumerator
            .GetDefaultAudioEndpoint(eRender, eConsole)
            .ok()
            .and_then(|d| d.GetId().ok())
            .map(|p| {
                let s = p.to_string().unwrap_or_default();
                CoTaskMemFree(Some(p.0 as *const _));
                s
            })
            .unwrap_or_default();

        if let Ok(col) = enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE) {
            let count = col.GetCount().unwrap_or(0);
            for i in 0..count {
                if let Ok(dev) = col.Item(i) {
                    let id = dev
                        .GetId()
                        .ok()
                        .map(|p| {
                            let s = p.to_string().unwrap_or_default();
                            CoTaskMemFree(Some(p.0 as *const _));
                            s
                        })
                        .unwrap_or_default();
                    let name = dev
                        .OpenPropertyStore(STGM_READ)
                        .ok()
                        .and_then(|store| store.GetValue(&PKEY_Device_FriendlyName).ok())
                        .and_then(|pv| {
                            PropVariantToStringAlloc(&pv).ok().map(|p| {
                                let s = p.to_string().unwrap_or_default();
                                CoTaskMemFree(Some(p.0 as *const _));
                                s
                            })
                        })
                        .unwrap_or_else(|| "Audio Output".into());

                    if !id.is_empty() {
                        result.push(AudioDeviceDto {
                            is_default: id == default_id,
                            id,
                            name,
                        });
                    }
                }
            }
        }
    }
    result
}

// Undocumented Windows IPolicyConfig COM interface for switching default audio playback endpoint
#[windows::core::interface("f8679f50-850a-41cf-9c72-430f290290c8")]
unsafe trait IPolicyConfig: windows::core::IUnknown {
    fn get_mix_format(&self) -> HRESULT;
    fn get_device_format(&self) -> HRESULT;
    fn reset_device_format(&self) -> HRESULT;
    fn set_device_format(&self) -> HRESULT;
    fn get_processing_period(&self) -> HRESULT;
    fn set_processing_period(&self) -> HRESULT;
    fn get_share_mode(&self) -> HRESULT;
    fn set_share_mode(&self) -> HRESULT;
    fn get_property_value(&self) -> HRESULT;
    fn set_property_value(&self) -> HRESULT;
    fn set_default_endpoint(&self, device_id: PCWSTR, role: ERole) -> HRESULT;
    fn set_endpoint_visibility(&self) -> HRESULT;
}

const CLSID_POLICY_CONFIG_CLIENT: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

pub fn set_default_audio_device(device_id: &str) -> bool {
    let wide: Vec<u16> = device_id.encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let Ok(policy): windows::core::Result<IPolicyConfig> =
            CoCreateInstance(&CLSID_POLICY_CONFIG_CLIENT, None, CLSCTX_ALL)
        else {
            return false;
        };
        let pcw = PCWSTR(wide.as_ptr());
        let r1 = policy.set_default_endpoint(pcw, eConsole).is_ok();
        let _ = policy.set_default_endpoint(pcw, eMultimedia);
        let _ = policy.set_default_endpoint(pcw, eCommunications);
        r1
    }
}

pub fn get_activity_state() -> ActivityStateDto {
    unsafe {
        let hwnd = GetForegroundWindow();
        let mut title_buf = [0u16; 256];
        let title_len = GetWindowTextW(hwnd, &mut title_buf);
        let foreground_title = String::from_utf16_lossy(&title_buf[..title_len.max(0) as usize]);

        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        let mut foreground_app = String::new();
        if pid > 0 {
            if let Ok(proc_handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                let mut path_buf = [0u16; 512];
                let plen = GetProcessImageFileNameW(proc_handle, &mut path_buf);
                if plen > 0 {
                    let full = String::from_utf16_lossy(&path_buf[..plen as usize]);
                    foreground_app = full.rsplit('\\').next().unwrap_or("").to_string();
                }
                let _ = windows::Win32::Foundation::CloseHandle(proc_handle);
            }
        }

        let mut lii = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        let idle_ms = if GetLastInputInfo(&mut lii).as_bool() {
            windows::Win32::System::SystemInformation::GetTickCount().wrapping_sub(lii.dwTime)
        } else {
            0
        };

        let mut is_fullscreen = match SHQueryUserNotificationState() {
            Ok(state) => {
                state == QUNS_BUSY || state == QUNS_RUNNING_D3D_FULL_SCREEN || state == QUNS_PRESENTATION_MODE
            }
            Err(_) => false,
        };

        // Also detect borderless fullscreen video/browser/game covering entire monitor
        if !is_fullscreen && !hwnd.0.is_null() {
            let mut wr = RECT::default();
            if GetWindowRect(hwnd, &mut wr).is_ok() {
                let hmon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
                let mut mi = MONITORINFO {
                    cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                    ..Default::default()
                };
                if GetMonitorInfoW(hmon, &mut mi).as_bool() {
                    let mr = mi.rcMonitor;
                    let low_app = foreground_app.to_lowercase();
                    // Never treat desktop/shell explorer as fullscreen
                    if low_app != "explorer.exe" && low_app != "media island.exe" && low_app != "electron.exe" {
                        if wr.left <= mr.left && wr.top <= mr.top && wr.right >= mr.right && wr.bottom >= mr.bottom {
                            is_fullscreen = true;
                        }
                    }
                }
            }
        }

        ActivityStateDto {
            foreground_app,
            foreground_title,
            idle_ms,
            is_fullscreen,
        }
    }
}

pub fn press_media_key(vk: u8) {
    unsafe {
        keybd_event(vk, 0, KEYEVENTF_EXTENDEDKEY, 0);
        keybd_event(vk, 0, KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP, 0);
    }
}

static SPOTIFY_SENT: AtomicBool = AtomicBool::new(false);

unsafe extern "system" fn enum_spotify_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    if !IsWindowVisible(hwnd).as_bool() {
        return BOOL(1);
    }
    let mut pid = 0u32;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));
    if let Ok(hproc) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
        let mut buf = [0u16; 260];
        let len = GetProcessImageFileNameW(hproc, &mut buf);
        let _ = windows::Win32::Foundation::CloseHandle(hproc);
        if len > 0 {
            let name = String::from_utf16_lossy(&buf[..len as usize]).to_lowercase();
            if name.ends_with("spotify.exe") {
                let mut tbuf = [0u16; 64];
                if GetWindowTextW(hwnd, &mut tbuf) > 0 {
                    let cmd = lparam.0 as isize;
                    SendMessageW(hwnd, WM_APPCOMMAND, WPARAM(0), LPARAM(cmd << 16));
                    SPOTIFY_SENT.store(true, Ordering::SeqCst);
                    return BOOL(0);
                }
            }
        }
    }
    BOOL(1)
}

pub fn send_spotify_app_command(app_command: isize) -> bool {
    SPOTIFY_SENT.store(false, Ordering::SeqCst);
    unsafe {
        let _ = EnumWindows(Some(enum_spotify_proc), LPARAM(app_command));
    }
    SPOTIFY_SENT.load(Ordering::SeqCst)
}

pub fn system_power(action: &str) -> bool {
    match action {
        "lock" => unsafe {
            windows::Win32::System::Shutdown::LockWorkStation().is_ok()
        },
        "sleep" => Command::new("rundll32.exe")
            .args(["powrprof.dll,SetSuspendState", "0,1,0"])
            .spawn()
            .is_ok(),
        "shutdown" => Command::new("shutdown.exe")
            .args(["/s", "/t", "3", "/c", "Media Island Remote Shutdown"])
            .spawn()
            .is_ok(),
        "restart" => Command::new("shutdown.exe")
            .args(["/r", "/t", "3", "/c", "Media Island Remote Restart"])
            .spawn()
            .is_ok(),
        _ => false,
    }
}

pub fn launch_target(target: &str) -> bool {
    let wide: Vec<u16> = target.encode_utf16().chain(std::iter::once(0)).collect();
    let op: Vec<u16> = "open\0".encode_utf16().collect();
    unsafe {
        let res = windows::Win32::UI::Shell::ShellExecuteW(
            HWND::default(),
            PCWSTR(op.as_ptr()),
            PCWSTR(wide.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL,
        );
        (res.0 as isize) > 32
    }
}

pub fn get_device_location() -> Option<DeviceLocationDto> {
    use windows::Devices::Geolocation::{GeolocationAccessStatus, Geolocator};
    use windows::Foundation::TimeSpan;
    use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};

    unsafe {
        let _ = RoInitialize(RO_INIT_MULTITHREADED);
    }

    let status = Geolocator::RequestAccessAsync().ok()?.get().ok()?;
    if status != GeolocationAccessStatus::Allowed {
        return None;
    }

    let locator = Geolocator::new().ok()?;
    let max_age = TimeSpan {
        Duration: 10 * 60 * 10_000_000, // 10 min in 100ns ticks
    };
    let timeout = TimeSpan {
        Duration: 3 * 10_000_000, // 3s timeout
    };
    let pos = locator
        .GetGeopositionAsyncWithAgeAndTimeout(max_age, timeout)
        .ok()?
        .get()
        .ok()?;
    let coord = pos.Coordinate().ok()?;
    let point = coord.Point().ok()?;
    let basic = point.Position().ok()?;
    if !basic.Latitude.is_finite() || !basic.Longitude.is_finite() {
        return None;
    }

    let mut city = String::new();
    let mut country = String::new();
    if let Ok(civic) = pos.CivicAddress() {
        if let Ok(c) = civic.City() {
            city = c.to_string();
        }
        if let Ok(co) = civic.Country() {
            country = co.to_string();
        }
    }

    Some(DeviceLocationDto {
        latitude: basic.Latitude,
        longitude: basic.Longitude,
        city,
        country,
    })
}
