#!/usr/bin/env python3
"""Synthesise the 6.69 s soundtrack entirely from code.

Sound design (matching the quiet, slightly mysterious source track):
  • 0.2–1.1 s — a swelling cosmic shimmer: airy high-band noise + a cluster of
    low harmonic partials around 130–450 Hz, with three distinct waves.
  • 3.9 s, 4.6 s, 4.95 s — very quiet sub-bass "presence" ticks.
  • 5.4 s, 6.1 s — barely audible dust-mote glints.
No recording or sample is used.
"""
from __future__ import annotations

from pathlib import Path
import json
import wave

import numpy as np
from scipy import signal

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "audio"
OUT.mkdir(parents=True, exist_ok=True)

SR = 44100
DURATION = 6.68734693877551
TARGET_RMS_DB = -41.45
SEED = 20261225


def rng_for(seed):
    return np.random.default_rng(seed)


def smooth_noise(rng, n, cutoff_hz, sr=SR):
    """Low-passed random control signal in [-1, 1]."""
    x = rng.standard_normal(n)
    sos = signal.butter(2, cutoff_hz, "lowpass", fs=sr, output="sos")
    x = signal.sosfilt(sos, x)
    m = np.max(np.abs(x)) + 1e-12
    return x / m


def env_from_points(t, points, kind="db"):
    """Piecewise smooth envelope. `points` = [(time, value), ...]."""
    pts = sorted(points)
    ts = np.array([p[0] for p in pts])
    vals = np.array([p[1] for p in pts], dtype=np.float64)
    interp = np.interp(t, ts, vals)
    if kind == "db":
        return np.where(interp <= -95, 0.0, 10.0 ** (interp / 20.0))
    return interp


def bandpass_noise(rng, n, lo, hi, order=2):
    x = rng.standard_normal(n)
    sos = signal.butter(order, [lo, hi], "bandpass", fs=SR, output="sos")
    x = signal.sosfilt(sos, x)
    return x / (np.std(x) + 1e-12)


def low_partials(rng, t, freqs):
    """A warm cluster of slowly breathing, slightly detuned sine partials."""
    out = np.zeros_like(t)
    for i, f in enumerate(freqs):
        wobble = 1.0 + 0.0025 * np.sin(2 * np.pi * (0.41 + 0.013 * i) * t + i * 1.7)
        phase = 0.5 * np.sin(2 * np.pi * (0.53 + 0.09 * rng.random()) * t + rng.random() * 6.283)
        amp = (1.0 / (1.0 + 0.09 * i)) * (0.78 + 0.22 * rng.random())
        breath = 0.68 + 0.32 * np.sin(2 * np.pi * (0.75 + 0.31 * i) * t + rng.random() * 6.283)
        out += amp * breath * np.sin(2 * np.pi * f * t * wobble + phase + 0.6 * i)
    return out


def synth():
    rng = rng_for(SEED)
    n = int(round(DURATION * SR))
    t = np.arange(n) / SR

    # ------------------------------------------------------------------ #
    # Main 0.16–1.12 s swell
    # ------------------------------------------------------------------ #
    # Broadband "stardust" layer: pinched mid/high noise with a nervous AM.
    h1 = bandpass_noise(rng, n, 1100, 6200, order=2)
    h2 = bandpass_noise(rng, n, 2800, 9200, order=2)
    am_fast = 0.58 + 0.42 * np.sin(2 * np.pi * 13.7 * t + 0.4 * np.sin(2 * np.pi * 2.3 * t))
    am_slow = 0.70 + 0.30 * smooth_noise(rng_for(SEED + 7), n, 14)
    high = (0.72 * h1 + 0.36 * h2) * am_fast * am_slow
    high_env = env_from_points(t, [
        (0.13, -120), (0.17, -65), (0.22, -37), (0.28, -44),
        (0.34, -35), (0.40, -30.5), (0.45, -32.5), (0.50, -37),
        (0.55, -38), (0.60, -32), (0.68, -33), (0.80, -38),
        (0.94, -36), (1.02, -43), (1.08, -63), (1.12, -120),
    ])

    # Low harmonic body: slow, warm, triphonic waves around 130–450 Hz.
    partial_freqs = [64.5, 108.0, 129.0, 150.5, 172.0, 193.5, 215.0, 236.5,
                     258.0, 279.5, 301.0, 322.5, 344.0, 365.5, 387.0, 408.5, 430.0, 451.5]
    low = low_partials(rng, t, partial_freqs)
    # A soft resonant noise bed under the tones gives the swell its "whoosh".
    low_noise = bandpass_noise(rng, n, 95, 620, order=2)
    low += 0.26 * low_noise
    low_env = env_from_points(t, [
        (0.13, -120), (0.17, -55), (0.21, -37), (0.25, -43),
        (0.29, -44), (0.33, -32), (0.38, -28), (0.43, -28),
        (0.47, -35), (0.52, -40), (0.555, -32), (0.585, -17.5),
        (0.605, -14.0), (0.63, -16), (0.66, -18.5), (0.70, -23),
        (0.74, -32), (0.78, -36), (0.83, -31), (0.87, -31),
        (0.92, -34), (0.97, -37), (1.02, -44), (1.07, -49),
        (1.10, -65), (1.115, -120),
    ])

    # A little "bell glint" in the upper mids to evoke star sparkle.
    glint = np.zeros(n)
    for f, amp, start, tau in [(1720, 0.20, 0.37, 0.14), (2320, 0.14, 0.42, 0.13),
                                (3190, 0.12, 0.59, 0.17), (4180, 0.075, 0.62, 0.15),
                                (2630, 0.09, 0.86, 0.12)]:
        tt = np.clip(t - start, 0, None)
        gate = (t >= start) & (t < start + tau * 6)
        glint += amp * np.exp(-tt / tau) * np.sin(2 * np.pi * f * tt + f) * gate
    glint *= np.clip((t - 0.3) / 0.15, 0, 1) * np.clip((1.12 - t) / 0.08, 0, 1)

    main = 0.42 * high * high_env + 0.92 * low * low_env + glint

    # Gentle lowpass on the very end of the swell to avoid any click.
    main *= np.clip((1.115 - t) / 0.025, 0, 1)

    # ------------------------------------------------------------------ #
    # Quiet sub-bass thumps / accidental-sounding ticks after the swell
    # ------------------------------------------------------------------ #
    ticks = np.zeros(n)
    tick_data = [
        # time,  f0,   amp,   decay, noise
        (2.675, 125.0, 0.00020, 0.032, 0.002),
        (3.285, 127.0, 0.00035, 0.040, 0.003),
        (3.795, 126.0, 0.00065, 0.035, 0.003),
        (3.895, 128.0, 0.0430, 0.032, 0.040),
        (4.215, 129.0, 0.00050, 0.035, 0.008),
        (4.595, 136.0, 0.0042, 0.042, 0.018),
        (4.635, 176.0, 0.0028, 0.025, 0.010),
        (4.905, 127.0, 0.0056, 0.050, 0.012),
        (5.365, 126.0, 0.00045, 0.045, 0.004),
        (6.105, 128.0, 0.00025, 0.060, 0.003),
    ]
    for start, f0, amp, tau, nz in tick_data:
        tt = t - start
        gate = (tt >= 0) & (tt < tau * 9)
        e = np.where(gate, np.exp(-np.clip(tt, 0, None) / tau), 0.0)
        tone = np.sin(2 * np.pi * f0 * tt + 0.003 * np.sin(2 * np.pi * 42 * tt))
        # Slight second harmonic matches the 176 Hz component of the 4.6 s tick.
        tone += 0.20 * np.sin(2 * np.pi * f0 * 1.47 * tt + 0.8)
        click = rng.standard_normal(n) * np.exp(-np.clip(tt, 0, None) / 0.0045) * gate
        ticks += amp * (tone + nz * click) * e

    # Extremely quiet dust crackle that keeps the long silence alive.
    room = bandpass_noise(rng_for(SEED + 33), n, 180, 1600) * 0.000035
    room *= np.clip((t - 1.15) / 0.25, 0, 1)

    mix = main + ticks + room

    # Smooth start (no click at t=0).
    mix *= np.clip(t / 0.012, 0, 1)

    # Match the overall loudness of the reference recording.
    rms = np.sqrt(np.mean(mix ** 2))
    target_rms = 10 ** (TARGET_RMS_DB / 20)
    mix *= target_rms / rms

    # Never exceed -17 dBFS; a soft ceiling catches any stray tick peak.
    ceiling = 0.138
    mix = np.tanh(mix / ceiling) * ceiling if np.max(np.abs(mix)) > ceiling else mix

    # The source is dual-mono; keep the same intimate mono image in both channels.
    stereo = np.column_stack([mix, mix]).astype(np.float32)
    return stereo, t, main, ticks


def write_wav(path: Path, stereo: np.ndarray):
    pcm = np.clip(np.rint(stereo * 32767.0), -32768, 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def main():
    stereo, t, main, ticks = synth()
    out = OUT / "soundtrack.wav"
    write_wav(out, stereo)
    rms = 20 * np.log10(np.sqrt(np.mean(stereo ** 2)) + 1e-12)
    peak = 20 * np.log10(np.max(np.abs(stereo)) + 1e-12)
    events = []
    for a, b in [(0.16, 1.12), (3.88, 4.08), (4.54, 4.8), (4.85, 5.15), (5.3, 5.56), (6.04, 6.28)]:
        seg = stereo[int(a * SR):int(b * SR), 0]
        events.append({"start": a, "end": b,
                       "rms_db": round(float(20 * np.log10(np.sqrt(np.mean(seg ** 2)) + 1e-12)), 2),
                       "peak_db": round(float(20 * np.log10(np.max(np.abs(seg)) + 1e-12)), 2)})
    meta = {"sample_rate": SR, "duration": DURATION, "channels": 2, "layout": "dual-mono",
            "rms_db": round(float(rms), 3), "peak_db": round(float(peak), 3), "events": events,
            "generator": "render/synth_audio.py (pure synthesis, no samples)"}
    (OUT / "soundtrack_meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8", newline="\n")
    print(json.dumps(meta, ensure_ascii=False, indent=2))
    print("wrote", out, out.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
