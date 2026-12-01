"""Tentukan rentang waktu klip tanpa LLM:
- YouTube: pakai heatmap "Most Replayed" (crowd-sourced, bukan AI).
- Lainnya (file lokal/TikTok/IG): deteksi jeda silence buat titik potong rapi,
  lalu ranking segmen berdasar loudness (RMS) sebagai proksi momen ramai.

Tiap klip juga dapat field "peak": titik waktu absolut paling "ramai" di dalam klip
itu sendiri (puncak heatmap micro-segment, atau jendela loudness tertinggi) — dipakai
opsional oleh fitur Hook (taruh momen paling klimaks di 5 detik pertama).
"""
from __future__ import annotations

from pathlib import Path

from .audio import detect_silences, extract_audio, segment_loudness
from .config import CLIP_DUR_HI, CLIP_DUR_LO


def _dedup_sort_pick(cands: list[dict], count: int) -> list[dict]:
    cands = sorted(cands, key=lambda c: -c["score"])
    picked: list[dict] = []
    for c in cands:
        if any(not (c["end"] <= p["start"] or c["start"] >= p["end"]) for p in picked):
            continue
        picked.append(c)
        if len(picked) >= count:
            break
    return sorted(picked, key=lambda c: c["start"])


def from_heatmap(heatmap: list[dict], duration: float, count: int) -> list[dict]:
    """heatmap: [{"start_time","end_time","value"}]. Perluas tiap puncak jadi klip
    CLIP_DUR_LO..HI detik, berpusat di puncak, dipotong di batas video."""
    cands = []
    for h in heatmap:
        center = (h["start_time"] + h["end_time"]) / 2
        half = CLIP_DUR_LO  # mulai dari durasi minimum, cukup utk "paling ramai + konteks"
        start = max(0.0, center - half * 0.3)
        end = min(duration, start + half)
        if end - start < CLIP_DUR_LO * 0.5:
            continue
        # center = puncak heatmap asli yang memicu klip ini -> peak alami buat hook.
        cands.append({"start": start, "end": end, "score": h["value"], "peak": center})
    return _dedup_sort_pick(cands, count)


def _from_audio_candidates(audio: Path, duration: float, count: int) -> list[dict]:
    """Potong di jeda silence terdekat jadi segmen CLIP_DUR_LO..HI detik, ranking by loudness."""
    silences = detect_silences(audio)
    # titik potong rapi: tengah tiap jeda silence (tidak motong di tengah kata)
    cut_points = sorted({0.0, duration} | {(s + e) / 2 for s, e in silences})

    cands = []
    i = 0
    while i < len(cut_points) - 1:
        start = cut_points[i]
        j = i + 1
        while j < len(cut_points) - 1 and cut_points[j] - start < CLIP_DUR_LO:
            j += 1
        end = cut_points[j]
        if end - start > CLIP_DUR_HI:
            end = start + CLIP_DUR_HI
        if end - start >= CLIP_DUR_LO * 0.6:
            loud = segment_loudness(audio, start, end)
            cands.append({"start": start, "end": end, "score": loud})
        i = j
    return _dedup_sort_pick(cands, count)


def _find_loud_peak(audio: Path, start: float, end: float, window: float) -> float:
    """Geser jendela sepanjang `window` detik di dalam [start,end], kembalikan TITIK TENGAH
    jendela paling keras (proksi non-AI buat 'momen paling klimaks' tanpa transkrip/LLM)."""
    dur = end - start
    if dur <= window:
        return (start + end) / 2
    step = max(1.0, window / 2)
    best_t, best_db = start, -999.0
    t = start
    while t + window <= end:
        db = segment_loudness(audio, t, t + window)
        if db > best_db:
            best_db, best_t = db, t
        t += step
    return best_t + window / 2


def pick(info: dict, work: Path, count: int, hook_dur: float | None = None) -> list[dict]:
    if info.get("heatmap"):
        return from_heatmap(info["heatmap"], info["duration"], count)

    audio = extract_audio(info["path"], work)
    clips = _from_audio_candidates(audio, info["duration"], count)
    for c in clips:
        if hook_dur:
            c["peak"] = _find_loud_peak(audio, c["start"], c["end"], hook_dur)
        else:
            c["peak"] = (c["start"] + c["end"]) / 2
    return clips
