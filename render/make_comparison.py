#!/usr/bin/env python3
"""Create documentation comparison media from a reference and our MP4.

Outputs (by default):
  docs/comparison.jpg              five key moments: source above, recreation below
  docs/comparison_side_by_side.mp4  side-by-side 1600×600 comparison with synthesized audio
"""
from __future__ import annotations

import argparse
import os
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

PROJECT = Path(__file__).resolve().parent.parent


def run(cmd):
    return subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)


def font(size, bold=False, light=False):
    """CJK-capable label font: env override, Windows YaHei, then common macOS/Linux fonts."""
    override = os.environ.get("GALAXY_FONT")
    windows = Path(r"C:\Windows\Fonts")
    names = [("msyhbd.ttc" if bold else ("msyhl.ttc" if light else "msyh.ttc"))]
    if bold:
        names += ["NotoSansCJK-Bold.ttc", "NotoSansCJKsc-Bold.otf", "wqy-zenhei.ttc"]
    else:
        names += ["NotoSansCJK-Regular.ttc", "NotoSansCJKsc-Regular.otf", "wqy-zenhei.ttc"]
    paths = [override] if override else []
    paths += [windows / name for name in names]
    paths += [Path("/System/Library/Fonts/PingFang.ttc")]
    paths += [Path("/usr/share/fonts/opentype/noto") / name for name in names]
    paths += [Path("/usr/share/fonts/truetype/wqy") / name for name in names]
    for path in paths:
        if path and path.exists():
            try:
                return ImageFont.truetype(str(path), size)
            except OSError:
                continue
    return ImageFont.load_default()


def extract(video, tmp, prefix):
    run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(video),
         "-vsync", "0", str(Path(tmp) / f"{prefix}_%04d.png")])


def load(path, size=None):
    im = Image.open(path).convert("RGB")
    if size:
        im = im.resize(size, Image.Resampling.LANCZOS)
    return im


def rounded(draw, box, r, fill):
    draw.rounded_rectangle(box, radius=r, fill=fill)


def label_chip(draw, xy, text, fnt, fill=(8, 6, 14, 185), ink=(248, 241, 255, 255)):
    x, y = xy
    b = draw.textbbox((0, 0), text, font=fnt)
    w, h = b[2] - b[0], b[3] - b[1]
    rounded(draw, (x, y, x + w + 22, y + h + 14), 10, fill)
    draw.text((x + 11, y + 6 - b[1]), text, font=fnt, fill=ink)
    return w + 22


def make_sheet(src_files, ren_files, out_jpg):
    times = [0.0, 1.65, 3.30, 4.95, 6.60]
    indices = [0, 33, 66, 99, 132]
    tw, th = 496, 372
    gap = 16
    margin = 34
    top = 124
    row_h = 42 + th + 30
    width = margin * 2 + tw * 5 + gap * 4
    height = top + row_h * 2 + 48
    bg = (7, 6, 13)
    sheet = Image.new("RGB", (width, height), bg)
    d = ImageDraw.Draw(sheet)

    # subtle top glow
    for y in range(0, 150):
        a = int(16 * (1 - y / 150) ** 2)
        d.line((0, y, width, y), fill=(bg[0] + a, bg[1] + a // 2 + 1, bg[2] + a + 5))
    d.text((margin, 28), "星际双规", font=font(38, bold=True), fill=(245, 238, 255))
    d.text((margin + 196, 42), "程序化复刻 · 关键帧对比", font=font(23, light=True), fill=(190, 171, 236))
    d.text((margin, 86), "800 × 600   ·   20 fps   ·   133 帧   ·   6.65 s     每个时间点：上排为原片，下排为代码复刻",
           font=font(16), fill=(139, 126, 174))
    d.line((margin, 112, width - margin, 112), fill=(42, 33, 70), width=1)

    for row, (files, name, accent) in enumerate([
        (src_files, "原片  SOURCE", (188, 160, 255)),
        (ren_files, "代码复刻  CODE RECREATION", (255, 207, 245)),
    ]):
        y0 = top + row * row_h
        cy = y0 + 3
        d.rounded_rectangle((margin, cy + 7, margin + 7, cy + 29), radius=3, fill=accent)
        d.text((margin + 16, cy + 3), name, font=font(20, bold=True), fill=accent)
        for col, idx in enumerate(indices):
            x = margin + col * (tw + gap)
            im = load(files[idx], (tw, th))
            # rounded mask
            mask = Image.new("L", (tw, th), 0)
            ImageDraw.Draw(mask).rounded_rectangle((0, 0, tw - 1, th - 1), radius=14, fill=255)
            sheet.paste(im, (x, y0 + 42), mask)
            # frame number + time chip
            chip = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
            cd = ImageDraw.Draw(chip)
            label_chip(cd, (12, 12), f"{times[col]:04.2f} s", font(15, bold=True))
            label_chip(cd, (tw - 112, 12), f"F{idx + 1:03d}", font(15))
            sheet.paste(chip, (x, y0 + 42), chip)
    sheet.save(out_jpg, quality=93, subsampling=0)
    print("saved", out_jpg, sheet.size)


def make_side_by_side(src_files, ren_files, audio_source, out_mp4):
    with tempfile.TemporaryDirectory() as td:
        n = min(len(src_files), len(ren_files))
        w, h = 1600, 600
        f_big = font(22, bold=True)
        f_small = font(15)
        for i in range(n):
            frame = Image.new("RGB", (w, h), (8, 7, 13))
            frame.paste(load(src_files[i], (800, 600)), (0, 0))
            frame.paste(load(ren_files[i], (800, 600)), (800, 0))
            d = ImageDraw.Draw(frame)
            d.line((800, 0, 800, h), fill=(70, 54, 110), width=2)
            label_chip(d, (16, 14), "原片  SOURCE", f_big, fill=(7, 5, 12, 175))
            label_chip(d, (816, 14), "代码复刻  CODE RECREATION", f_big, fill=(7, 5, 12, 175))
            label_chip(d, (16, h - 46), f"t = {i / 20:05.2f} s   /   F{i + 1:03d}", f_small, fill=(7, 5, 12, 150))
            label_chip(d, (w - 332, h - 46), "800×600 · 20 fps · 6.65 s", f_small, fill=(7, 5, 12, 150))
            frame.save(Path(td) / f"c_{i + 1:04d}.jpg", quality=94, subsampling=0)
        run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
             "-framerate", "20", "-start_number", "1", "-i", str(Path(td) / "c_%04d.jpg"),
             "-i", str(audio_source), "-map", "0:v:0", "-map", "1:a:0",
             "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
             "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
             "-r", "20", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
             "-metadata", "title=星际双规 · 原片 / 代码复刻 并排对比", str(out_mp4)])
    print("saved", out_mp4)


def main():
    ap = argparse.ArgumentParser()
    default_source = os.environ.get("GALAXY_REFERENCE") or str(PROJECT / "reference" / "星际双规.mp4")
    ap.add_argument("--source", default=default_source,
                    help="reference clip (or set GALAXY_REFERENCE); not distributed with this repo")
    ap.add_argument("--recreation", default=str(PROJECT / "output" / "星际双规_代码复刻.mp4"))
    ap.add_argument("--audio", default=str(PROJECT / "audio" / "soundtrack.wav"))
    ap.add_argument("--out-video", default=str(PROJECT / "docs" / "comparison_side_by_side.mp4"))
    ap.add_argument("--out-sheet", default=str(PROJECT / "docs" / "comparison.jpg"))
    args = ap.parse_args()
    for label, path in [("reference", args.source), ("recreation", args.recreation), ("audio", args.audio)]:
        if not Path(path).exists():
            ap.error(f"{label} not found: {path}. Place the reference clip at reference/星际双规.mp4 or pass --source.")
    with tempfile.TemporaryDirectory() as ts, tempfile.TemporaryDirectory() as tr:
        extract(args.source, ts, "src")
        extract(args.recreation, tr, "ren")
        sf = sorted(Path(ts).glob("src_*.png"))
        rf = sorted(Path(tr).glob("ren_*.png"))
        Path(args.out_sheet).parent.mkdir(parents=True, exist_ok=True)
        make_sheet(sf, rf, args.out_sheet)
        make_side_by_side(sf, rf, args.audio, args.out_video)


if __name__ == "__main__":
    main()
