"""Ambil video sumber: URL (YouTube/TikTok/Instagram via yt-dlp, termasuk heatmap kalau ada)
atau file lokal. Satu panggilan yt-dlp dipakai untuk dua hal: download + ambil metadata heatmap,
supaya tidak perlu request/scrape terpisah ke YouTube (yt-dlp sudah menjaga parser-nya up to date)."""
from __future__ import annotations

import subprocess
import threading
from pathlib import Path

import yt_dlp

from .config import FFPROBE, LOCAL_EXTS

# Kaskade client YouTube: client web/tv/ios kena blokir ("page needs to be reloaded") per
# Nov 2026. android_vr kasih 1080p + heatmap tapi URL unduhnya kadang 403 (video populer
# tertentu diproteksi ekstra). android selalu lolos unduh (bukti: 2x test nyata) tapi maks
# 360p. Coba yang terbaik dulu, turun kualitas kalau gagal — tetap jalan daripada error total.
CLIENT_CASCADE = [["android_vr"], ["android"], None]


def is_url(src: str) -> bool:
    return src.startswith("http://") or src.startswith("https://")


def fetch(src: str, dest_dir: Path, cancel_event: threading.Event | None = None) -> dict:
    """Kembalikan dict: {"path": Path, "title": str, "duration": float, "heatmap": list|None}.
    heatmap: [{"start_time": float, "end_time": float, "value": float 0..1}, ...] kalau yt-dlp
    berhasil mengekstraknya (YouTube saja; platform lain selalu None)."""
    dest_dir.mkdir(parents=True, exist_ok=True)
    if is_url(src):
        return _fetch_url(src, dest_dir, cancel_event)

    path = Path(src).expanduser().resolve()
    if not path.exists():
        raise FileNotFoundError(f"File tidak ditemukan: {path}")
    if path.suffix.lower() not in LOCAL_EXTS:
        raise ValueError(f"Format tidak didukung: {path.suffix}. Didukung: {sorted(LOCAL_EXTS)}")
    return {"path": path, "title": path.stem, "duration": probe_duration(path), "heatmap": None}


def _fetch_url(src: str, dest_dir: Path, cancel_event: threading.Event | None) -> dict:
    out_tmpl = str(dest_dir / "source.%(ext)s")
    last_err: Exception | None = None

    def _hook(d: dict) -> None:
        if cancel_event is not None and cancel_event.is_set():
            raise KeyboardInterrupt("Dibatalkan pengguna")

    for clients in CLIENT_CASCADE:
        if cancel_event is not None and cancel_event.is_set():
            raise KeyboardInterrupt("Dibatalkan pengguna")
        opts = {
            "format": "bv*[height<=1080]+ba/b[height<=1080]",
            "outtmpl": out_tmpl,
            "merge_output_format": "mp4",
            "quiet": True,
            "no_warnings": True,
            "progress_hooks": [_hook],
        }
        if clients:
            opts["extractor_args"] = {"youtube": {"player_client": clients}}
        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(src, download=True)
                path = Path(ydl.prepare_filename(info))
                if not path.exists():
                    path = path.with_suffix(".mp4")
            return {
                "path": path,
                "title": info.get("title") or "video",
                "duration": float(info.get("duration") or probe_duration(path)),
                "heatmap": info.get("heatmap"),
            }
        except yt_dlp.utils.DownloadError as e:
            last_err = e
            for p in dest_dir.glob("source.*"):  # bersihkan unduhan parsial sebelum coba client lain
                p.unlink(missing_ok=True)
            continue
    raise RuntimeError(f"Gagal download dari semua client yt-dlp. Error terakhir: {last_err}")


def probe_duration(path: Path) -> float:
    out = subprocess.run(
        [FFPROBE, "-v", "error", "-show_entries", "format=duration",
         "-of", "default=noprint_wrappers=1:nokey=1", str(path)],
        capture_output=True, text=True, check=True,
    )
    return float(out.stdout.strip())
