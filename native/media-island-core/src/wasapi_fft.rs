use std::f32::consts::PI;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use rustfft::{num_complex::Complex, FftPlanner};
use windows::Win32::Media::Audio::{
    eConsole, eRender, IAudioCaptureClient, IAudioClient, IMMDeviceEnumerator, MMDeviceEnumerator,
    AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK,
    WAVEFORMATEXTENSIBLE, WAVE_FORMAT_PCM,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
    COINIT_MULTITHREADED,
};

use crate::Emitter;

const FFT_SIZE: usize = 1024;
const BANDS: usize = 48;

#[derive(Clone)]
pub struct FftController {
    enabled: Arc<AtomicBool>,
}

impl FftController {
    pub fn set_enabled(&self, val: bool) {
        self.enabled.store(val, Ordering::Relaxed);
    }
}

pub fn start_fft_worker(emitter: Emitter) -> FftController {
    let enabled = Arc::new(AtomicBool::new(false));
    let enabled_clone = enabled.clone();

    std::thread::spawn(move || {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }

        let mut planner = FftPlanner::<f32>::new();
        let fft = planner.plan_fft_forward(FFT_SIZE);
        let hann: Vec<f32> = (0..FFT_SIZE)
            .map(|i| 0.5 * (1.0 - (2.0 * PI * i as f32 / (FFT_SIZE as f32 - 1.0)).cos()))
            .collect();

        let mut ring = vec![0.0f32; FFT_SIZE];
        let mut ring_pos = 0usize;
        let mut smoothed = vec![0.0f32; BANDS];
        let mut was_silent = true;

        loop {
            if !enabled_clone.load(Ordering::Relaxed) {
                if !was_silent {
                    was_silent = true;
                    smoothed.fill(0.0);
                    emitter.emit(&serde_json::json!({ "type": "fft", "bands": vec![0.0f32; BANDS] }));
                }
                std::thread::sleep(Duration::from_millis(80));
                continue;
            }

            // Active WASAPI loopback session
            if unsafe {
                run_capture_session(
                    &enabled_clone,
                    &emitter,
                    &*fft,
                    &hann,
                    &mut ring,
                    &mut ring_pos,
                    &mut smoothed,
                    &mut was_silent,
                )
            }
            .is_err()
            {
                std::thread::sleep(Duration::from_millis(250));
            }
        }
    });

    FftController { enabled }
}

unsafe fn run_capture_session(
    enabled: &AtomicBool,
    emitter: &Emitter,
    fft: &dyn rustfft::Fft<f32>,
    hann: &[f32],
    ring: &mut [f32],
    ring_pos: &mut usize,
    smoothed: &mut [f32],
    was_silent: &mut bool,
) -> windows::core::Result<()> {
    let enumerator: IMMDeviceEnumerator =
        CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
    let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole)?;
    let audio_client: IAudioClient = device.Activate(CLSCTX_ALL, None)?;

    let pwfx = audio_client.GetMixFormat()?;
    if pwfx.is_null() {
        return Err(windows::core::Error::from_win32());
    }
    let wfx = *pwfx;
    let sample_rate = wfx.nSamplesPerSec.max(8000) as f32;
    let channels = wfx.nChannels.max(1) as usize;
    let bits_per_sample = wfx.wBitsPerSample;
    let format_tag = wfx.wFormatTag;
    let is_float = if format_tag == 3 {
        // WAVE_FORMAT_IEEE_FLOAT
        true
    } else if format_tag == 0xFFFE {
        // WAVE_FORMAT_EXTENSIBLE: check SubFormat Data1 == 3 (IEEE_FLOAT)
        let ext = *(pwfx as *const WAVEFORMATEXTENSIBLE);
        ext.SubFormat.data1 == 3
    } else {
        false
    };

    // 40ms buffer
    audio_client.Initialize(
        AUDCLNT_SHAREMODE_SHARED,
        AUDCLNT_STREAMFLAGS_LOOPBACK,
        400_000,
        0,
        pwfx,
        None,
    )?;
    CoTaskMemFree(Some(pwfx as *const _));

    let capture: IAudioCaptureClient = audio_client.GetService()?;
    audio_client.Start()?;

    let mut spectrum_in = vec![Complex::new(0.0f32, 0.0f32); FFT_SIZE];
    let mut last_emit = Instant::now();

    while enabled.load(Ordering::Relaxed) {
        std::thread::sleep(Duration::from_millis(18));

        let mut packet_len = capture.GetNextPacketSize()?;
        let mut received_audio = false;

        while packet_len > 0 {
            let mut data_ptr: *mut u8 = std::ptr::null_mut();
            let mut num_frames = 0u32;
            let mut flags = 0u32;

            if capture
                .GetBuffer(&mut data_ptr, &mut num_frames, &mut flags, None, None)
                .is_err()
            {
                let _ = audio_client.Stop();
                return Err(windows::core::Error::from_win32());
            }

            let is_silent_flag = (flags & (AUDCLNT_BUFFERFLAGS_SILENT.0 as u32)) != 0;
            if !is_silent_flag && !data_ptr.is_null() && num_frames > 0 {
                received_audio = true;
                for frame in 0..(num_frames as usize) {
                    let mut mono = 0.0f32;
                    if is_float && bits_per_sample == 32 {
                        let ptr = (data_ptr as *const f32).add(frame * channels);
                        for ch in 0..channels {
                            mono += *ptr.add(ch);
                        }
                    } else if format_tag == WAVE_FORMAT_PCM as u16 && bits_per_sample == 16 {
                        let ptr = (data_ptr as *const i16).add(frame * channels);
                        for ch in 0..channels {
                            mono += (*ptr.add(ch) as f32) / 32768.0;
                        }
                    }
                    mono /= channels as f32;
                    ring[*ring_pos] = mono;
                    *ring_pos = (*ring_pos + 1) % FFT_SIZE;
                }
            }

            let _ = capture.ReleaseBuffer(num_frames);
            packet_len = capture.GetNextPacketSize()?;
        }

        if last_emit.elapsed() < Duration::from_millis(22) {
            continue;
        }
        last_emit = Instant::now();

        if !received_audio {
            // Smooth decay toward zero
            let mut any_nonzero = false;
            for b in smoothed.iter_mut() {
                *b *= 0.72;
                if *b < 0.01 {
                    *b = 0.0;
                } else {
                    any_nonzero = true;
                }
            }
            if any_nonzero || !*was_silent {
                *was_silent = !any_nonzero;
                emitter.emit(&serde_json::json!({ "type": "fft", "bands": smoothed }));
            }
            continue;
        }

        for i in 0..FFT_SIZE {
            let idx = (*ring_pos + i) % FFT_SIZE;
            spectrum_in[i] = Complex::new(ring[idx] * hann[i], 0.0);
        }
        fft.process(&mut spectrum_in);

        let nyquist = sample_rate / 2.0;
        let min_freq = 35.0f32;
        let max_freq = nyquist.min(14000.0);
        let mut peak = 0.0f32;

        for b in 0..BANDS {
            let f0 = min_freq * (max_freq / min_freq).powf(b as f32 / BANDS as f32);
            let f1 = min_freq * (max_freq / min_freq).powf((b + 1) as f32 / BANDS as f32);
            let k0 = ((f0 * FFT_SIZE as f32) / sample_rate).floor().max(1.0) as usize;
            let k1 = ((f1 * FFT_SIZE as f32) / sample_rate)
                .ceil()
                .min((FFT_SIZE / 2 - 1) as f32) as usize;

            let mut max_mag = 0.0f32;
            for k in k0..=k1.max(k0) {
                let m = spectrum_in[k].norm() / (FFT_SIZE as f32 * 0.25);
                if m > max_mag {
                    max_mag = m;
                }
            }

            // Compress dynamic range logarithmically for clean visual bars
            let scaled = (1.0 + max_mag * 28.0).ln() / 3.4;
            let clamped = scaled.clamp(0.0, 1.0);
            if clamped > peak {
                peak = clamped;
            }

            if clamped > smoothed[b] {
                smoothed[b] = smoothed[b] * 0.35 + clamped * 0.65;
            } else {
                smoothed[b] = smoothed[b] * 0.76 + clamped * 0.24;
            }
            smoothed[b] = (smoothed[b] * 1000.0).round() / 1000.0;
        }

        if peak > 0.005 || !*was_silent {
            *was_silent = peak <= 0.005;
            emitter.emit(&serde_json::json!({ "type": "fft", "bands": smoothed }));
        }
    }

    let _ = audio_client.Stop();
    Ok(())
}

// Keep unused CoUninitialize import clean if referenced later
#[allow(dead_code)]
fn _unused() {
    unsafe { CoUninitialize(); }
}
