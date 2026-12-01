"""Potong klip dari video sumber, crop tengah ke 9:16, scale ke 1080x1920, burn caption,
opsional watermark teks ATAU gambar di posisi pilihan."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

from .config import FFMPEG, FFPROBE

OUT_W, OUT_H = 1080, 1920
MARGIN = 24

# Posisi watermark: (x, y) buat drawtext (pakai tw/th = ukuran teks, w/h = ukuran frame)
# dan buat overlay gambar (pakai overlay_w/overlay_h, main_w/main_h) secara terpisah di bawah.
TEXT_POS = {
    "top-left": (f"{MARGIN}", f"{MARGIN}"),
    "top-right": (f"w-tw-{MARGIN}", f"{MARGIN}"),
    "bottom-left": (f"{MARGIN}", f"h-th-{MARGIN}"),
    "bottom-right": (f"w-tw-{MARGIN}", f"h-th-{MARGIN}"),
    "center": ("(w-tw)/2", "(h-th)/2"),
}
IMAGE_POS = {
    "top-left": (f"{MARGIN}", f"{MARGIN}"),
    "top-right": (f"main_w-overlay_w-{MARGIN}", f"{MARGIN}"),
    "bottom-left": (f"{MARGIN}", f"main_h-overlay_h-{MARGIN}"),
    "bottom-right": (f"main_w-overlay_w-{MARGIN}", f"main_h-overlay_h-{MARGIN}"),
    "center": ("(main_w-overlay_w)/2", "(main_h-overlay_h)/2"),
}


def probe_dimensions(path: Path) -> tuple[int, int]:
    out = subprocess.run(
        [FFPROBE, "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=width,height", "-of", "json", str(path)],
        capture_output=True, text=True, check=True,
    )
    s = json.loads(out.stdout)["streams"][0]
    return int(s["width"]), int(s["height"])


def _center_crop_box(src_w: int, src_h: int) -> tuple[int, int, int, int]:
    """Kembalikan (w, h, x, y) kotak crop 9:16 terbesar yang muat & center di sumber."""
    target_ratio = 9 / 16
    if src_w / src_h > target_ratio:
        h = src_h
        w = round(h * target_ratio)
    else:
        w = src_w
        h = round(w / target_ratio)
    x = (src_w - w) // 2
    y = (src_h - h) // 2
    return w, h, x, y


def render_clip(source: Path, start: float, end: float, ass_path: Path | None,
                 out_path: Path, watermark: dict | None = None) -> None:
    """watermark: {"type": "text"|"image", "text"?, "color"?, "image_path"?,
    "position": "top-left"|"top-right"|"bottom-left"|"bottom-right"|"center",
    "opacity": 0..1, "scale": 0..1 (lebar relatif thd OUT_W, khusus image)} atau None."""
    src_w, src_h = probe_dimensions(source)
    cw, ch, cx, cy = _center_crop_box(src_w, src_h)
    dur = end - start

    base_vf = [f"crop={cw}:{ch}:{cx}:{cy}", f"scale={OUT_W}:{OUT_H}"]
    if ass_path is not None:
        base_vf.append(f"ass={ass_path.as_posix()}")

    wm_type = (watermark or {}).get("type")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    cmd = [FFMPEG, "-y", "-ss", str(start), "-i", str(source)]

    if wm_type == "image" and watermark.get("image_path"):
        pos = IMAGE_POS.get(watermark.get("position", "top-right"), IMAGE_POS["top-right"])
        opacity = float(watermark.get("opacity", 0.85))
        wm_w = max(32, round(OUT_W * float(watermark.get("scale", 0.22))))
        cmd += ["-loop", "1", "-i", str(watermark["image_path"])]
        filter_complex = (
            f"[0:v]{','.join(base_vf)}[base];"
            f"[1:v]scale={wm_w}:-2,format=rgba,colorchannelmixer=aa={opacity}[wm];"
            f"[base][wm]overlay={pos[0]}:{pos[1]}[outv]"
        )
        cmd += [
            "-t", str(dur), "-filter_complex", filter_complex,
            "-map", "[outv]", "-map", "0:a?",
        ]
    else:
        vf = list(base_vf)
        if wm_type == "text" and watermark.get("text"):
            safe = watermark["text"].replace(":", "\\:").replace("'", "\\'")
            color = watermark.get("color", "#FFFFFF").lstrip("#")
            opacity = float(watermark.get("opacity", 0.85))
            pos = TEXT_POS.get(watermark.get("position", "top-right"), TEXT_POS["top-right"])
            vf.append(
                f"drawtext=text='{safe}':fontcolor=0x{color}@{opacity}:fontsize=36:"
                f"x={pos[0]}:y={pos[1]}:box=1:boxcolor=black@0.35:boxborderw=8"
            )
        cmd += ["-t", str(dur), "-vf", ",".join(vf)]

    cmd += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "128k",
            str(out_path)]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"ffmpeg render gagal: {r.stderr[-2000:]}")


def render_clip_hook(source: Path, clip_start: float, clip_end: float,
                      hook_start: float, hook_end: float,
                      hook_ass: Path | None, main_ass: Path | None,
                      out_path: Path, watermark: dict | None = None) -> None:
    """Render klip dengan momen puncak (hook_start..hook_end) diulang di 5 detik pertama,
    lalu disambung ke klip utuh (clip_start..clip_end) secara normal. hook_ass/main_ass:
    file caption masing-masing segmen (boleh None kalau caption dimatikan)."""
    src_w, src_h = probe_dimensions(source)
    cw, ch, cx, cy = _center_crop_box(src_w, src_h)
    base = f"crop={cw}:{ch}:{cx}:{cy},scale={OUT_W}:{OUT_H}"
    v0 = base + (f",ass={hook_ass.as_posix()}" if hook_ass else "")
    v1 = base + (f",ass={main_ass.as_posix()}" if main_ass else "")

    out_path.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        FFMPEG, "-y",
        "-ss", str(hook_start), "-t", str(hook_end - hook_start), "-i", str(source),
        "-ss", str(clip_start), "-t", str(clip_end - clip_start), "-i", str(source),
    ]
    parts = [
        f"[0:v]{v0}[v0];", f"[1:v]{v1}[v1];",
        "[v0][0:a][v1][1:a]concat=n=2:v=1:a=1[vcat][acat];",
    ]

    wm_type = (watermark or {}).get("type")
    if wm_type == "image" and watermark.get("image_path"):
        pos = IMAGE_POS.get(watermark.get("position", "top-right"), IMAGE_POS["top-right"])
        opacity = float(watermark.get("opacity", 0.85))
        wm_w = max(32, round(OUT_W * float(watermark.get("scale", 0.22))))
        cmd += ["-loop", "1", "-i", str(watermark["image_path"])]
        parts.append(
            f"[2:v]scale={wm_w}:-2,format=rgba,colorchannelmixer=aa={opacity}[wm];"
            f"[vcat][wm]overlay={pos[0]}:{pos[1]}[outv]"
        )
        video_map = "[outv]"
    elif wm_type == "text" and watermark.get("text"):
        safe = watermark["text"].replace(":", "\\:").replace("'", "\\'")
        color = watermark.get("color", "#FFFFFF").lstrip("#")
        opacity = float(watermark.get("opacity", 0.85))
        pos = TEXT_POS.get(watermark.get("position", "top-right"), TEXT_POS["top-right"])
        parts.append(
            f"[vcat]drawtext=text='{safe}':fontcolor=0x{color}@{opacity}:fontsize=36:"
            f"x={pos[0]}:y={pos[1]}:box=1:boxcolor=black@0.35:boxborderw=8[outv]"
        )
        video_map = "[outv]"
    else:
        parts[-1] = parts[-1].rstrip(";")  # concat output dipakai langsung, tanpa titik koma nyangkut
        video_map = "[vcat]"

    # Batasi durasi output = hook + klip utuh. Tanpa ini, gambar watermark yang di-`-loop`
    # membuat overlay tak pernah berakhir dan ffmpeg render selamanya.
    total_dur = (hook_end - hook_start) + (clip_end - clip_start)
    cmd += [
        "-filter_complex", "".join(parts),
        "-map", video_map, "-map", "[acat]",
        "-t", str(total_dur),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
        "-c:a", "aac", "-b:a", "128k",
        str(out_path),
    ]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"ffmpeg render hook gagal: {r.stderr[-2000:]}")


def mix_music(video_in: Path, music: Path, out_path: Path, music_volume: float = 0.25,
              voice_volume: float = 1.0) -> None:
    """Campur musik latar ke audio klip. Video disalin tanpa re-encode (cepat); musik di-loop
    kalau lebih pendek dari klip dan dipotong di akhir klip."""
    fc = (f"[0:a]volume={voice_volume}[a0];[1:a]volume={music_volume}[a1];"
          "[a0][a1]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]")
    cmd = [FFMPEG, "-y", "-i", str(video_in), "-stream_loop", "-1", "-i", str(music),
           "-filter_complex", fc, "-map", "0:v", "-map", "[aout]",
           "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-shortest", str(out_path)]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"ffmpeg mix musik gagal: {r.stderr[-2000:]}")
