"""Job manager in-memory + thread background — cukup untuk pemakaian lokal single-user."""
from __future__ import annotations

import json
import shutil
import threading
import time
import uuid
from pathlib import Path

from . import pipeline, render, subtitle
from .config import OUTPUT_ROOT
from .pipeline import JobCancelled, run_job

_jobs: dict[str, dict] = {}
_cancel_events: dict[str, threading.Event] = {}
# Konteks untuk edit ulang klip (jalur sumber, kata per klip, hook, watermark) — tidak diekspos ke API.
_ctx: dict[str, dict] = {}
_edit_locks: dict[str, threading.Lock] = {}
_preview_locks: dict[str, threading.Lock] = {}
_lock = threading.Lock()


def _worker(job_id: str, source: str, count: int, watermark: dict | None,
            subtitle_style: dict | None, no_captions: bool, hook: dict | None,
            keep_source: bool, cancel_event: threading.Event) -> None:
    def on_event(stage: str, message: str, data: dict) -> None:
        with _lock:
            if job_id not in _jobs:
                return
            _jobs[job_id]["log"].append({"stage": stage, "message": message, "ts": time.time()})
            _jobs[job_id]["stage"] = stage
            if "progress" in data:
                _jobs[job_id]["progress"] = data["progress"]
            if "title" in data:
                _jobs[job_id]["title"] = data["title"]
            if "duration" in data:
                _jobs[job_id]["duration"] = data["duration"]

    try:
        result = run_job(source, count, keep_source, watermark, subtitle_style, no_captions,
                          hook=hook, on_event=on_event, cancel_event=cancel_event,
                          keep_for_edit=True)
        dirname = Path(result["out_dir"]).name
        clips = [
            {"file": c["file"], "start": c["start"], "end": c["end"], "score": c["score"],
             "text": c["text"], "srt_file": c["srt_file"], "index": i,
             "editable": c.get("words_file") is not None,
             "url": f"/clips/{dirname}/{c['file']}",
             "srt_url": f"/clips/{dirname}/{c['srt_file']}" if c.get("srt_file") else None}
            for i, c in enumerate(result["clips"], 1)
        ]
        with _lock:
            if job_id in _jobs:
                _jobs[job_id]["state"] = "done"
                _jobs[job_id]["clips"] = clips
                _ctx[job_id] = {
                    "work_dir": Path(result["work_dir"]), "source": Path(result["source"]),
                    "out_dir": Path(result["out_dir"]), "hook": hook, "watermark": watermark,
                    "subtitle_style": subtitle_style, "clips": result["clips"], "edits": {},
                }
            else:
                shutil.rmtree(result["work_dir"], ignore_errors=True)
    except JobCancelled:
        with _lock:
            if job_id in _jobs:
                _jobs[job_id]["state"] = "cancelled"
                _jobs[job_id]["error"] = "Dibatalkan pengguna"
    except Exception as e:  # noqa: BLE001
        with _lock:
            if job_id in _jobs:
                _jobs[job_id]["state"] = "error"
                _jobs[job_id]["error"] = str(e)
    finally:
        with _lock:
            _cancel_events.pop(job_id, None)


def start(source: str, count: int, watermark: dict | None, subtitle_style: dict | None,
          no_captions: bool, hook: dict | None, keep_source: bool) -> str:
    job_id = uuid.uuid4().hex[:12]
    cancel_event = threading.Event()
    with _lock:
        _jobs[job_id] = {
            "job_id": job_id, "source": source, "state": "running", "stage": "queued",
            "progress": 0, "log": [], "clips": [], "error": None, "title": None,
            "duration": None, "created_at": time.time(),
        }
        _cancel_events[job_id] = cancel_event
    threading.Thread(
        target=_worker,
        args=(job_id, source, count, watermark, subtitle_style, no_captions, hook, keep_source,
              cancel_event),
        daemon=True,
    ).start()
    return job_id


def get(job_id: str) -> dict | None:
    with _lock:
        job = _jobs.get(job_id)
        return dict(job) if job else None


def list_all() -> list[dict]:
    with _lock:
        jobs = sorted(_jobs.values(), key=lambda j: -j["created_at"])
        return [{k: v for k, v in j.items() if k != "log"} for j in jobs]


def cancel(job_id: str) -> bool:
    with _lock:
        ev = _cancel_events.get(job_id)
        if ev is None:
            return False
        ev.set()
        return True


def _clamp(v: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, v))


def _find_clip(job_id: str, index: int):
    """(ctx, clip) untuk job selesai yang sumbernya masih ada, atau (None, pesan_error)."""
    with _lock:
        job = _jobs.get(job_id)
        ctx = _ctx.get(job_id)
    if job is None or ctx is None or job["state"] != "done":
        return None, "Job belum selesai atau sumbernya sudah dihapus."
    if not 1 <= index <= len(ctx["clips"]):
        return None, "Klip tidak ditemukan."
    return ctx, ctx["clips"][index - 1]


def _music_file(ctx: dict, index: int) -> Path | None:
    found = sorted(ctx["work_dir"].glob(f"music_{index:02d}.*"))
    return found[0] if found else None


def _default_edit(ctx: dict, c: dict) -> dict:
    h = ctx.get("hook") or {}
    return {
        "captions": c.get("words_file") is not None,
        "subtitle_style": {**subtitle.DEFAULT_STYLE, **(ctx.get("subtitle_style") or {})},
        "trim_start": 0.0, "trim_end": 0.0,
        "hook_enabled": bool(h.get("enabled")), "hook_duration": float(h.get("duration", 5.0)),
        "music_name": None, "music_volume": 0.25, "voice_volume": 1.0,
        "music_fade": 0.0, "music_offset": 0.0,
    }


def _load_words(ctx: dict, c: dict) -> list[dict] | None:
    if not c.get("words_file"):
        return None
    return json.loads((ctx["work_dir"] / c["words_file"]).read_text(encoding="utf-8"))


def edit_state(job_id: str, index: int) -> dict:
    """Pengaturan edit terakhir klip + baris caption asli (untuk pratinjau di editor)."""
    ctx, c = _find_clip(job_id, index)
    if ctx is None:
        return {"error": c}
    state = {**_default_edit(ctx, c), **ctx["edits"].get(index, {})}
    words = _load_words(ctx, c)
    orig_dur = c["end"] - c["start"]
    return {
        "state": state, "editable": words is not None, "orig_duration": orig_dur,
        "lines": subtitle.group_lines(words, orig_dur) if words else [],
        "has_music": _music_file(ctx, index) is not None,
    }


def preview_path(job_id: str, index: int) -> Path | None:
    """Video pratinjau polos (tanpa caption/musik) dari bagian klip asli; dibuat sekali lalu di-cache."""
    ctx, c = _find_clip(job_id, index)
    if ctx is None:
        return None
    path = ctx["work_dir"] / f"preview_{index:02d}.mp4"
    with _lock:
        lock = _preview_locks.setdefault(job_id, threading.Lock())
    with lock:
        if not path.exists():
            render.render_preview(ctx["source"], c["start"], c["end"], path)
    return path


def music_path(job_id: str, index: int) -> Path | None:
    ctx, _ = _find_clip(job_id, index)
    return _music_file(ctx, index) if ctx else None


def edit_clip(job_id: str, index: int, p: dict, music_upload: Path | None = None,
              music_name: str | None = None) -> dict:
    """Render ulang satu klip dari sumber tersimpan: style/posisi subtitle, potong awal/akhir,
    hook, dan musik. `p` berisi pengaturan (lihat _default_edit) + remove_music.
    Mengembalikan klip terbaru, atau {"error": ...}. Blocking (jalankan di threadpool)."""
    ctx, c = _find_clip(job_id, index)
    if ctx is None:
        return {"error": c}
    with _lock:
        lock = _edit_locks.setdefault(job_id, threading.Lock())
    if not lock.acquire(blocking=False):
        return {"error": "Klip ini sedang dirender, tunggu sebentar."}
    try:
        work, out_dir = ctx["work_dir"], ctx["out_dir"]
        orig_dur = c["end"] - c["start"]
        if orig_dur < 1.5:
            return {"error": "Klip terlalu pendek untuk diedit."}
        ts = _clamp(float(p.get("trim_start", 0)), 0.0, orig_dur - 1.0)
        te = _clamp(float(p.get("trim_end", 0)), 0.0, orig_dur - ts - 1.0)
        start, end = c["start"] + ts, c["end"] - te
        dur = end - start

        all_words = _load_words(ctx, c)
        words = None
        if all_words is not None:
            words = [{"word": w["word"], "start": w["start"] - ts, "end": w["end"] - ts}
                     for w in all_words if w["end"] > ts and w["start"] < ts + dur]
        captions = bool(p.get("captions", True)) and words is not None

        peak = c.get("peak")
        eff = {**c, "start": start, "end": end,
               "peak": _clamp(peak if peak is not None else (start + end) / 2, start, end)}
        hook = {"enabled": bool(p.get("hook_enabled")),
                "duration": _clamp(float(p.get("hook_duration", 5.0)), 1.0, max(1.0, dur))}

        # Musik disimpan per klip di folder kerja supaya edit berikutnya tetap membawanya.
        prev = ctx["edits"].get(index, {})
        name = prev.get("music_name")
        if music_upload is not None:
            for old in work.glob(f"music_{index:02d}.*"):
                old.unlink(missing_ok=True)
            shutil.copyfile(music_upload, work / f"music_{index:02d}{music_upload.suffix.lower()}")
            name = music_name or music_upload.name
        elif p.get("remove_music"):
            for old in work.glob(f"music_{index:02d}.*"):
                old.unlink(missing_ok=True)
            name = None
        mfile = _music_file(ctx, index)
        if mfile is None:
            name = None

        final = out_dir / c["file"]
        tmp = out_dir / f".edit_{c['file']}"
        pipeline.render_one(ctx["source"], eff, words if captions else None, work, index,
                            tmp if mfile else final, p.get("subtitle_style") or {}, hook,
                            ctx["watermark"])
        if mfile:
            try:
                render.mix_music(tmp, mfile, final,
                                 _clamp(float(p.get("music_volume", 0.25)), 0.0, 2.0),
                                 _clamp(float(p.get("voice_volume", 1.0)), 0.0, 2.0),
                                 max(0.0, float(p.get("music_offset", 0.0))),
                                 _clamp(float(p.get("music_fade", 0.0)), 0.0, 10.0))
            finally:
                tmp.unlink(missing_ok=True)
        if words is not None and c.get("srt_file"):
            subtitle.build_srt(words, dur, out_dir / c["srt_file"])

        ctx["edits"][index] = {
            "captions": captions, "subtitle_style": p.get("subtitle_style") or {},
            "trim_start": ts, "trim_end": te, "hook_enabled": hook["enabled"],
            "hook_duration": hook["duration"], "music_name": name,
            "music_volume": p.get("music_volume", 0.25), "voice_volume": p.get("voice_volume", 1.0),
            "music_fade": p.get("music_fade", 0.0), "music_offset": p.get("music_offset", 0.0),
        }
        with _lock:
            clip = _jobs[job_id]["clips"][index - 1]
            base = clip["url"].split("?")[0]
            clip["url"] = f"{base}?v={int(time.time() * 1000)}"  # paksa browser muat ulang
            clip["start"], clip["end"] = start, end
            if words is not None:
                clip["text"] = subtitle.plain_text(words)
            return dict(clip)
    except Exception as e:  # noqa: BLE001
        return {"error": str(e)[-500:]}
    finally:
        lock.release()


def _drop_ctx(job_id: str) -> Path | None:
    ctx = _ctx.pop(job_id, None)
    _edit_locks.pop(job_id, None)
    _preview_locks.pop(job_id, None)
    return ctx["work_dir"] if ctx else None


def delete(job_id: str) -> bool:
    """Hapus job dari riwayat + hasil render di disk. Menolak kalau job masih berjalan
    (batalkan dulu)."""
    with _lock:
        job = _jobs.get(job_id)
        if job is None:
            return False
        if job["state"] == "running":
            return False
        out_dir = _out_dir_of(job)
        work_dir = _drop_ctx(job_id)
        del _jobs[job_id]
    for d in (out_dir, work_dir):
        if d and d.exists():
            shutil.rmtree(d, ignore_errors=True)
    return True


def clear_finished() -> int:
    """Hapus semua job yang sudah selesai/error/dibatalkan + hasil render-nya. Kembalikan jumlah
    yang dihapus. Dipakai tombol 'bersihkan' di UI untuk hemat disk."""
    with _lock:
        to_remove = [jid for jid, j in _jobs.items() if j["state"] != "running"]
        out_dirs = [_out_dir_of(_jobs[jid]) for jid in to_remove]
        for jid in to_remove:
            out_dirs.append(_drop_ctx(jid))
            del _jobs[jid]
    for d in out_dirs:
        if d and d.exists():
            shutil.rmtree(d, ignore_errors=True)
    return len(to_remove)


def _out_dir_of(job: dict) -> Path | None:
    if not job["clips"]:
        return None
    first_url = job["clips"][0]["url"]  # "/clips/<dirname>/<file>"
    dirname = first_url.split("/")[2]
    return OUTPUT_ROOT / dirname
