"""Konstanta bersama: path kerja/output, binari ffmpeg, model whisper."""
from pathlib import Path

import imageio_ffmpeg

WORK_ROOT = Path.home() / ".clipstash" / "work"
OUTPUT_ROOT = Path.home() / "Videos" / "ClipStash"

# Binari ffmpeg sistem (brew) biasanya tanpa libass/drawtext. Pakai static build
# bundel imageio-ffmpeg yang terbukti punya filter ass/subtitles/drawtext/silencedetect.
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
FFPROBE = "ffprobe"  # dari PATH sistem; hanya baca durasi/metadata, tak perlu filter khusus

WHISPER_MODEL = "small"  # keseimbangan akurasi/disk (~480MB) vs large-v3-turbo (~1.6GB)
WHISPER_CACHE = Path.home() / ".clipstash" / "models"

LOCAL_EXTS = {".mp4", ".mov", ".mkv", ".webm", ".avi"}

# Target durasi klip (detik)
CLIP_DUR_LO = 25.0
CLIP_DUR_HI = 75.0
