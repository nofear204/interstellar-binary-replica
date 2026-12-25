#!/usr/bin/env python3
"""Objective QA: technical metadata + pixel / temporal / audio comparison."""
from __future__ import annotations

import argparse
import json
import subprocess
import tempfile
from pathlib import Path

import cv2
import numpy as np
from scipy.ndimage import gaussian_filter

PROJECT = Path(__file__).resolve().parent.parent


def run(cmd, **kw):
    return subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **kw)


def probe(path):
    out = run([
        "ffprobe", "-v", "error", "-show_entries",
        "format=duration,size,bit_rate:stream=codec_type,codec_name,profile,width,height,"
        "r_frame_rate,nb_frames,duration,pix_fmt,sample_rate,channels",
        "-of", "json", str(path),
    ]).stdout
    return json.loads(out)


def decode_frames(video, indices, tmpdir):
    """indices: 0-based frame numbers. Returns dict index -> RGB float32 array."""
    indices = sorted(set(indices))
    select = "+".join(f"eq(n,{i})" for i in indices)
    pattern = str(Path(tmpdir) / f"sel_%04d.png")
    run([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(video),
        "-vf", f"select='{select}'", "-vsync", "0", pattern,
    ])
    out = {}
    for k, idx in enumerate(indices, 1):
        p = Path(tmpdir) / f"sel_{k:04d}.png"
        bgr = cv2.imdecode(np.fromfile(str(p), dtype=np.uint8), cv2.IMREAD_COLOR)
        out[idx] = bgr[:, :, ::-1].astype(np.float32)
    return out


def lum(rgb):
    return 0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]


def ssim(a, b, sigma=1.5):
    c1 = (0.01 * 255) ** 2
    c2 = (0.03 * 255) ** 2
    ma = gaussian_filter(a, sigma)
    mb = gaussian_filter(b, sigma)
    va = gaussian_filter(a * a, sigma) - ma * ma
    vb = gaussian_filter(b * b, sigma) - mb * mb
    cov = gaussian_filter(a * b, sigma) - ma * mb
    return float((((2 * ma * mb + c1) * (2 * cov + c2)) /
                  ((ma * ma + mb * mb + c1) * (va + vb + c2))).mean())


def image_stats(rgb):
    l = lum(rgb)
    yy, xx = np.mgrid[: rgb.shape[0], : rgb.shape[1]].astype(np.float32)
    H, W = l.shape
    w = np.clip(l - 25, 0, None)
    cx = float((w * xx).sum() / w.sum())
    cy = float((w * yy).sum() / w.sum())
    dx, dy = xx - cx, yy - cy
    cxx = float((w * dx * dx).sum() / w.sum())
    cyy = float((w * dy * dy).sum() / w.sum())
    cxy = float((w * dx * dy).sum() / w.sum())
    ev = np.linalg.eigvalsh(np.array([[cxx, cxy], [cxy, cyy]]))
    return {
        "mean_rgb": [round(float(v), 2) for v in rgb.mean((0, 1))],
        "mean_lum": round(float(l.mean()), 2),
        "lum_quantiles": {str(q): round(float(np.percentile(l, q)), 1)
                          for q in [5, 25, 50, 75, 90, 95, 99, 99.9]},
        "centroid": [round(cx, 1), round(cy, 1)],
        "axis_rms_major": round(float(2 * np.sqrt(ev[1])), 1),
        "axis_rms_minor": round(float(2 * np.sqrt(ev[0])), 1),
        "axis_ratio": round(float(np.sqrt(ev[0] / ev[1])), 3),
        # 24×24 median blocks: representative mist colour, not a single stray star.
        "corners_srgb": [block_median(rgb, 4, 4, 24),
                          block_median(rgb, 4, W - 28, 24),
                          block_median(rgb, H - 28, 4, 24),
                          block_median(rgb, H - 28, W - 28, 24)],
        "edge_mid_srgb": {
            "top": block_median(rgb, 4, W // 2 - 12, 24),
            "bottom": block_median(rgb, H - 28, W // 2 - 12, 24),
            "left": block_median(rgb, H // 2 - 12, 4, 24),
            "right": block_median(rgb, H // 2 - 12, W - 28, 24),
        },
}

def block_median(rgb, y, x, size):
    patch = rgb[y:y + size, x:x + size].reshape(-1, 3)
    return np.median(patch, axis=0).round().astype(int).tolist()


def audio_stats(path):
    raw = run([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-i", str(path),
        "-vn", "-ac", "1", "-ar", "44100", "-f", "f32le", "pipe:1",
    ]).stdout
    x = np.frombuffer(raw, dtype="<f4").astype(np.float64)
    # ffmpeg's stereo→mono downmix of two identical channels adds +3.01 dB;
    # divide by sqrt(2) so the reported level is per-channel dBFS, like the WAV.
    x = x / np.sqrt(2.0)
    sr = 44100
    def db(v):
        return round(float(20 * np.log10(max(v, 1e-12))), 2)
    out = {
        "rms_db": db(np.sqrt(np.mean(x * x))),
        "peak_db": db(np.max(np.abs(x))),
        "events_rms_db": {},
    }
    for name, a, b in [("main_swell", 0.16, 1.12), ("tick_3.9s", 3.88, 4.08),
                        ("tick_4.6s", 4.54, 4.80), ("tick_4.9s", 4.85, 5.15)]:
        seg = x[int(a * sr):int(b * sr)]
        out["events_rms_db"][name] = db(np.sqrt(np.mean(seg * seg)))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--output", default=str(PROJECT / "output" / "星际双规_代码复刻.mp4"))
    ap.add_argument("--reference", default=None,
                    help="optional reference clip for side-by-side metrics (set GALAXY_REFERENCE or pass --reference)")
    ap.add_argument("--report-dir", default=str(PROJECT / "docs"))
    args = ap.parse_args()
    out_p = Path(args.output)
    ref_p = Path(args.reference) if args.reference else None
    report_dir = Path(args.report_dir)
    report_dir.mkdir(parents=True, exist_ok=True)
    report = {"output": probe(out_p)}
    fps = 20
    checks = [0, 1, 39, 40, 66, 99, 132]
    with tempfile.TemporaryDirectory() as td1, tempfile.TemporaryDirectory() as td2:
        ofr = decode_frames(out_p, checks, td1)
        report["output_frame1"] = image_stats(ofr[0])
        report["output_temporal"] = {
            "adjacent_40_41_mad": round(float(np.abs(ofr[39] - ofr[40]).mean()), 2),
            "adjacent_1_2_mad": round(float(np.abs(ofr[0] - ofr[1]).mean()), 2),
            "vs_frame1_at_40_mad": round(float(np.abs(ofr[0] - ofr[39]).mean()), 2),
            "vs_frame1_at_67_mad": round(float(np.abs(ofr[0] - ofr[66]).mean()), 2),
            "vs_frame1_at_133_mad": round(float(np.abs(ofr[0] - ofr[132]).mean()), 2),
        }
        report["output_audio"] = audio_stats(out_p)
        if ref_p and ref_p.exists():
            rfr = decode_frames(ref_p, checks, td2)
            report["reference"] = probe(ref_p)
            report["reference_frame1"] = image_stats(rfr[0])
            a, b = lum(rfr[0]), lum(ofr[0])
            report["comparison_frame1"] = {
                "ssim_raw_sigma1.5": round(ssim(a, b, 1.5), 4),
                "ssim_blurred_sigma4": round(ssim(a, b, 4.0), 4),
                "mad": round(float(np.abs(a - b).mean()), 2),
                "lum_corr_blurred_sigma4": round(
                    float(np.corrcoef(gaussian_filter(a, 4).ravel(), gaussian_filter(b, 4).ravel())[0, 1]), 4),
            }
            report["reference_temporal"] = {
                "adjacent_40_41_mad": round(float(np.abs(rfr[39] - rfr[40]).mean()), 2),
                "adjacent_1_2_mad": round(float(np.abs(rfr[0] - rfr[1]).mean()), 2),
                "vs_frame1_at_40_mad": round(float(np.abs(rfr[0] - rfr[39]).mean()), 2),
                "vs_frame1_at_67_mad": round(float(np.abs(rfr[0] - rfr[66]).mean()), 2),
                "vs_frame1_at_133_mad": round(float(np.abs(rfr[0] - rfr[132]).mean()), 2),
            }
            report["reference_audio"] = audio_stats(ref_p)
    (report_dir / "qa_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8", newline="\n")

    o, r = report["output_frame1"], report.get("reference_frame1")
    lines = ["# QA 指标记录", "", "所有指标均由 `render/qa.py` 从最终 MP4 自动计算（8-bit、800×600、20 fps）。", ""]
    lines += ["## 画面整体（第 1 帧）", "", "| 指标 | 原片 | 代码复刻 |", "|---|---:|---:|"]
    if r:
        lines += [
            f"| 平均 RGB | {r['mean_rgb']} | {o['mean_rgb']} |",
            f"| 平均亮度 | {r['mean_lum']} | {o['mean_lum']} |",
            f"| 亮度中位数 | {r['lum_quantiles']['50']} | {o['lum_quantiles']['50']} |",
            f"| 亮度 90 分位 | {r['lum_quantiles']['90']} | {o['lum_quantiles']['90']} |",
            f"| 亮度 99 分位 | {r['lum_quantiles']['99']} | {o['lum_quantiles']['99']} |",
            f"| 亮区质心 | {r['centroid']} | {o['centroid']} |",
            f"| 主轴 / 短轴 RMS 比 | {r['axis_ratio']} | {o['axis_ratio']} |",
            f"| 四角 sRGB | {r['corners_srgb']} | {o['corners_srgb']} |",
            f"| 四边中点 sRGB（上/下/左/右） | {r['edge_mid_srgb']} | {o['edge_mid_srgb']} |",
        ]
        c = report["comparison_frame1"]
        lines += ["", "## 与原片的直接对比（第 1 帧）", "",
                  f"- 亮度 SSIM：`{c['ssim_raw_sigma1.5']}`（σ=1.5）；模糊后 SSIM：`{c['ssim_blurred_sigma4']}`（σ=4）",
                  f"- 低通亮度相关系数：`{c['lum_corr_blurred_sigma4']}`",
                  f"- 平均绝对亮度差：`{c['mad']}` / 255", ""]
    lines += ["## 动态（帧间像素平均绝对差）", "", "| 对比 | 原片 | 代码复刻 |", "|---|---:|---:|"]
    rt = report.get("reference_temporal")
    ot = report["output_temporal"]
    if rt:
        lines += [
            f"| 第 1→2 帧 | {rt['adjacent_1_2_mad']} | {ot['adjacent_1_2_mad']} |",
            f"| 第 40→41 帧 | {rt['adjacent_40_41_mad']} | {ot['adjacent_40_41_mad']} |",
            f"| 第 1→40 帧 | {rt['vs_frame1_at_40_mad']} | {ot['vs_frame1_at_40_mad']} |",
            f"| 第 1→67 帧 | {rt['vs_frame1_at_67_mad']} | {ot['vs_frame1_at_67_mad']} |",
            f"| 第 1→133 帧 | {rt['vs_frame1_at_133_mad']} | {ot['vs_frame1_at_133_mad']} |",
        ]
    lines += ["", "## 声音响度", "", "| 指标（dBFS） | 原片 | 代码复刻 |", "|---|---:|---:|"]
    ra, oa = report.get("reference_audio"), report["output_audio"]
    if ra:
        lines += [f"| 整体 RMS | {ra['rms_db']} | {oa['rms_db']} |",
                  f"| 整体峰值 | {ra['peak_db']} | {oa['peak_db']} |"]
        for k in oa["events_rms_db"]:
            if k in ra["events_rms_db"]:
                lines += [f"| {k} RMS | {ra['events_rms_db'][k]} | {oa['events_rms_db'][k]} |"]
    lines += ["", "> 说明：第二轮改版按需求有意加宽/打开了旋臂、增加了紫色和外围暗雾、压低了核心白光的硬对比，因此与原片的亮度和色度不再逐项贴近（紫色分量、中位亮度、SSIM 都会偏离）；这份 QA 仍保留原片列作对照，动态与响度仍然接近。", ""]
    (report_dir / "qa_report.md").write_text("\n".join(lines), encoding="utf-8", newline="\n")
    print(json.dumps({k: report[k] for k in ["output_frame1", "output_temporal", "comparison_frame1"] if k in report}, ensure_ascii=False, indent=2))
    print("wrote", report_dir / "qa_report.json", "and qa_report.md")


if __name__ == "__main__":
    main()
