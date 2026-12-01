"""Transkrip offline (faster-whisper, model Small) — dipanggil per-klip saja (bukan seluruh
video), jadi cepat walau video sumber panjang. Model didownload sekali ke WHISPER_CACHE."""
from __future__ import annotations

import subprocess
from pathlib import Path

from faster_whisper import WhisperModel

from .config import FFMPEG, WHISPER_CACHE, WHISPER_MODEL

_model: WhisperModel | None = None


def load_model() -> WhisperModel:
    global _model
    if _model is None:
        WHISPER_CACHE.mkdir(parents=True, exist_ok=True)
        _model = WhisperModel(WHISPER_MODEL, device="cpu", compute_type="int8",
                               download_root=str(WHISPER_CACHE))
    return _model


def transcribe_clip(model: WhisperModel, video: Path, start: float, end: float,
                     work: Path, idx: int) -> list[dict]:
    """Kembalikan kata-kata dalam klip dengan timestamp RELATIF ke awal klip (dipakai subtitle.py)."""
    clip_audio = work / f"asr_{idx:02d}.wav"
    subprocess.run(
        [FFMPEG, "-y", "-ss", str(start), "-to", str(end), "-i", str(video),
         "-vn", "-ac", "1", "-ar", "16000", str(clip_audio)],
        capture_output=True, check=True,
    )
    segments, _ = model.transcribe(str(clip_audio), word_timestamps=True, vad_filter=True)
    words = []
    for seg in segments:
        for w in (seg.words or []):
            words.append({"word": w.word, "start": w.start, "end": w.end})
    clip_audio.unlink(missing_ok=True)
    return words
