"""Job manager in-memory + thread background — cukup untuk pemakaian lokal single-user."""
from __future__ import annotations

import json
import shutil
import threading
import time
import uuid
from pathlib import Path

from . import pipeline, render
from .config import OUTPUT_ROOT
from .pipeline import JobCancelled, run_job

_jobs: dict[str, dict] = {}
_cancel_events: dict[str, threading.Event] = {}
# Konteks untuk edit ulang klip (jalur sumber, kata per klip, hook, watermark) — tidak diekspos ke API.
_ctx: dict[str, dict] = {}
_edit_locks: dict[str, threading.Lock] = {}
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
                    "clips": result["clips"],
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


def edit_clip(job_id: str, index: int, subtitle_style: dict | None, captions: bool,
              music_path: Path | None, music_volume: float, voice_volume: float) -> dict:
    """Render ulang satu klip dari sumber tersimpan dengan style subtitle / musik baru.
    Mengembalikan klip terbaru, atau {"error": ...}. Blocking (jalankan di threadpool)."""
    with _lock:
        job = _jobs.get(job_id)
        ctx = _ctx.get(job_id)
        lock = _edit_locks.setdefault(job_id, threading.Lock())
    if job is None or ctx is None or job["state"] != "done":
        return {"error": "Job belum selesai atau sumbernya sudah dihapus."}
    if not 1 <= index <= len(ctx["clips"]):
        return {"error": "Klip tidak ditemukan."}
    c = ctx["clips"][index - 1]
    if not lock.acquire(blocking=False):
        return {"error": "Klip ini sedang dirender, tunggu sebentar."}
    try:
        work, out_dir = ctx["work_dir"], ctx["out_dir"]
        words = None
        if captions and c.get("words_file"):
            words = json.loads((work / c["words_file"]).read_text(encoding="utf-8"))
        final = out_dir / c["file"]
        tmp = out_dir / f".edit_{c['file']}"
        pipeline.render_one(ctx["source"], c, words, work, index,
                            tmp if music_path else final, subtitle_style, ctx["hook"],
                            ctx["watermark"])
        if music_path:
            try:
                render.mix_music(tmp, music_path, final, music_volume, voice_volume)
            finally:
                tmp.unlink(missing_ok=True)
        with _lock:
            clip = _jobs[job_id]["clips"][index - 1]
            base = clip["url"].split("?")[0]
            clip["url"] = f"{base}?v={int(time.time() * 1000)}"  # paksa browser muat ulang
            return dict(clip)
    except Exception as e:  # noqa: BLE001
        return {"error": str(e)[-500:]}
    finally:
        lock.release()


def _drop_ctx(job_id: str) -> Path | None:
    ctx = _ctx.pop(job_id, None)
    _edit_locks.pop(job_id, None)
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
