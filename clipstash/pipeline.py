"""Orkestrasi pipeline inti, dipakai baik oleh web server maupun CLI.
Tidak ada I/O konsol di sini — semua progres lewat callback `on_event`."""
from __future__ import annotations

import json
import re
import shutil
import threading
import uuid
from pathlib import Path
from typing import Callable

from . import fetch, highlights, render, subtitle, transcribe
from .config import OUTPUT_ROOT, WORK_ROOT

OnEvent = Callable[[str, str, dict], None]


class JobCancelled(Exception):
    """Dilempar saat job dibatalkan pengguna lewat tombol batalkan di UI."""


def slugify(title: str) -> str:
    s = re.sub(r"[^\w\s-]", "", title).strip().lower()
    return re.sub(r"[-\s]+", "-", s)[:60] or "video"


def _noop(stage: str, message: str, data: dict) -> None:
    pass


def _check(cancel_event: threading.Event | None) -> None:
    if cancel_event is not None and cancel_event.is_set():
        raise JobCancelled("Dibatalkan pengguna")


def _clamp_hook(peak: float, hook_dur: float, clip_start: float, clip_end: float) -> tuple[float, float]:
    """Jendela hook_dur detik di sekitar `peak`, tetap di dalam batas klip sendiri."""
    hook_dur = min(hook_dur, clip_end - clip_start)
    hook_start = max(clip_start, min(peak - hook_dur / 2, clip_end - hook_dur))
    return hook_start, hook_start + hook_dur


def render_one(source: Path, c: dict, words: list[dict] | None, work: Path, i: int,
               out_path: Path, subtitle_style: dict | None, hook: dict | None,
               watermark: dict | None, cancel_event: threading.Event | None = None) -> None:
    """Render satu klip (opsional hook + caption + watermark). `words=None` -> tanpa caption.
    Dipakai run_job dan editor (render ulang dengan style/musik baru)."""
    dur = c["end"] - c["start"]
    hook_enabled = bool((hook or {}).get("enabled"))
    hook_dur = float((hook or {}).get("duration", 5.0))
    ass_path = None
    if words is not None:
        ass_path = work / f"cap_{i:02d}.ass"
        subtitle.build_ass(words, dur, ass_path, subtitle_style)
    if hook_enabled:
        hook_start, hook_end = _clamp_hook(c["peak"], hook_dur, c["start"], c["end"])
        hook_ass = None
        if ass_path is not None:
            lo, hi = hook_start - c["start"], hook_end - c["start"]
            hook_words = [
                {"word": w["word"], "start": w["start"] - lo, "end": w["end"] - lo}
                for w in words if w["end"] > lo and w["start"] < hi
            ]
            hook_ass = work / f"hook_{i:02d}.ass"
            subtitle.build_ass(hook_words, hook_end - hook_start, hook_ass, subtitle_style)
        render.render_clip_hook(source, c["start"], c["end"], hook_start, hook_end,
                                 hook_ass, ass_path, out_path, watermark, cancel_event)
    else:
        render.render_clip(source, c["start"], c["end"], ass_path, out_path, watermark, cancel_event)


def run_job(src: str, count: int = 5, keep_source: bool = False,
            watermark: dict | None = None, subtitle_style: dict | None = None,
            no_captions: bool = False, hook: dict | None = None, on_event: OnEvent = _noop,
            cancel_event: threading.Event | None = None,
            keep_for_edit: bool = False) -> dict:
    """Kembalikan {"out_dir": str, "clips": [{"file": str, "start": float, "end": float,
    "score": float, "text": str, "srt_file": str|None}]}. Melempar exception kalau gagal/dibatalkan."""
    session = uuid.uuid4().hex[:8]
    work = WORK_ROOT / session
    work.mkdir(parents=True, exist_ok=True)

    try:
        on_event("fetching", f"Mengambil video: {src}", {"progress": 5})
        info = fetch.fetch(src, work, cancel_event)
        _check(cancel_event)
        on_event("fetched", f"{info['title']} ({info['duration']:.0f}s)", {
            "title": info["title"], "duration": info["duration"],
            "has_heatmap": bool(info.get("heatmap")), "progress": 15,
        })

        hook_enabled = bool((hook or {}).get("enabled"))
        hook_dur = float((hook or {}).get("duration", 5.0))
        on_event("picking", f"Memilih {count} momen...", {"progress": 20})
        clips = highlights.pick(info, work, count, hook_dur if hook_enabled else None)
        if not clips:
            raise RuntimeError("Tidak ada momen yang bisa dipilih (video terlalu pendek/senyap).")
        on_event("picked", f"Dapat {len(clips)} klip.", {"count": len(clips), "progress": 25})
        _check(cancel_event)

        model = None
        if not no_captions:
            on_event("model", "Memuat model Whisper (sekali saja)...", {"progress": 30})
            model = transcribe.load_model()

        out_dir = OUTPUT_ROOT / f"{slugify(info['title'])}-{session}"
        out_dir.mkdir(parents=True, exist_ok=True)

        results = []
        for i, c in enumerate(clips, 1):
            _check(cancel_event)
            dur = c["end"] - c["start"]
            progress = 30 + round((i - 1) / len(clips) * 65)
            on_event("rendering", f"Klip {i}/{len(clips)}: {c['start']:.1f}s-{c['end']:.1f}s",
                      {"index": i, "total": len(clips), "progress": progress})
            words = None
            text = ""
            srt_file = None
            if model is not None:
                words = transcribe.transcribe_clip(model, info["path"], c["start"], c["end"], work, i)
                (work / f"words_{i:02d}.json").write_text(json.dumps(words), encoding="utf-8")
                srt_file = f"klip_{i:02d}.srt"
                subtitle.build_srt(words, dur, out_dir / srt_file)
                text = subtitle.plain_text(words)
            fname = f"klip_{i:02d}.mp4"
            render_one(info["path"], c, words, work, i, out_dir / fname, subtitle_style, hook, watermark, cancel_event)
            results.append({
                "file": fname, "start": c["start"], "end": c["end"], "score": c["score"],
                "text": text, "srt_file": srt_file, "peak": c.get("peak"),
                "words_file": f"words_{i:02d}.json" if words is not None else None,
            })

        if not keep_source and not keep_for_edit:
            shutil.rmtree(work, ignore_errors=True)

        on_event("done", f"Selesai. {len(results)} klip.", {"out_dir": str(out_dir), "progress": 100})
        return {"out_dir": str(out_dir), "clips": results, "work_dir": str(work),
                "source": str(info["path"])}
    except (JobCancelled, KeyboardInterrupt, render.RenderCancelled):
        shutil.rmtree(work, ignore_errors=True)
        raise JobCancelled("Dibatalkan pengguna")
    except Exception:
        shutil.rmtree(work, ignore_errors=True)
        raise
