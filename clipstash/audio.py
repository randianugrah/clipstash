"""Ekstrak audio & deteksi jeda alami (silencedetect) + volume per segmen (astats) —
dipakai sebagai fallback non-AI kalau sumber bukan YouTube (tanpa heatmap)."""
import re
import subprocess
from pathlib import Path

from .config import FFMPEG

SILENCE_NOISE_DB = "-30dB"
SILENCE_MIN_DUR = 0.5  # detik


def extract_audio(video: Path, dest: Path) -> Path:
    out = dest / "audio.wav"
    subprocess.run(
        [FFMPEG, "-y", "-i", str(video), "-vn", "-ac", "1", "-ar", "16000", str(out)],
        capture_output=True, check=True,
    )
    return out


def detect_silences(audio: Path) -> list[tuple[float, float]]:
    """Kembalikan daftar (silence_start, silence_end) dari filter silencedetect."""
    r = subprocess.run(
        [FFMPEG, "-i", str(audio), "-af",
         f"silencedetect=noise={SILENCE_NOISE_DB}:d={SILENCE_MIN_DUR}", "-f", "null", "-"],
        capture_output=True, text=True,
    )
    starts = [float(m) for m in re.findall(r"silence_start:\s*([\d.]+)", r.stderr)]
    ends = [float(m) for m in re.findall(r"silence_end:\s*([\d.]+)", r.stderr)]
    return list(zip(starts, ends))


def segment_loudness(audio: Path, start: float, end: float) -> float:
    """RMS level (dB, makin besar makin keras) suatu rentang waktu audio — proxi momen ramai
    (teriak/ketawa/musik) tanpa model AI apa pun."""
    r = subprocess.run(
        [FFMPEG, "-ss", str(start), "-to", str(end), "-i", str(audio),
         "-af", "astats=metadata=1:reset=1", "-f", "null", "-"],
        capture_output=True, text=True,
    )
    vals = [float(m) for m in re.findall(r"RMS level dB:\s*(-?[\d.]+)", r.stderr)]
    return sum(vals) / len(vals) if vals else -90.0
