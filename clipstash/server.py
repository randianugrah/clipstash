"""Server web lokal (127.0.0.1 saja). Jalankan: python -m clipstash"""
import shutil
import uuid
import webbrowser
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, Form, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import jobs, subtitle
from .config import LOCAL_EXTS, OUTPUT_ROOT, WORK_ROOT

WEB_DIR = Path(__file__).resolve().parent / "web"
WEB_DIR.mkdir(parents=True, exist_ok=True)
OUTPUT_ROOT.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="ClipStash")


IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
AUDIO_EXTS = {".mp3", ".m4a", ".wav", ".aac", ".ogg", ".flac"}


@app.post("/api/jobs")
async def create_job(
    source: str = Form(""),
    file: Optional[UploadFile] = None,
    count: int = Form(5),
    no_captions: bool = Form(False),
    keep_source: bool = Form(False),
    watermark_type: str = Form("none"),
    watermark_text: str = Form(""),
    watermark_color: str = Form("#FFFFFF"),
    watermark_position: str = Form("top-right"),
    watermark_opacity: float = Form(0.85),
    watermark_scale: float = Form(0.22),
    watermark_image: Optional[UploadFile] = None,
    subtitle_font: str = Form("Arial"),
    subtitle_size: int = Form(64),
    subtitle_color: str = Form("#FFFFFF"),
    subtitle_outline_color: str = Form("#000000"),
    subtitle_position: str = Form("bottom"),
    subtitle_bold: bool = Form(True),
    subtitle_box: bool = Form(False),
    subtitle_box_color: str = Form("#000000"),
    hook_enabled: bool = Form(False),
    hook_duration: float = Form(5.0),
):
    src = source.strip()
    if file is not None and file.filename:
        ext = Path(file.filename).suffix.lower()
        if ext not in LOCAL_EXTS:
            return JSONResponse({"error": f"Format tidak didukung: {ext}"}, status_code=400)
        upload_dir = WORK_ROOT / "uploads" / uuid.uuid4().hex[:8]
        upload_dir.mkdir(parents=True, exist_ok=True)
        dest = upload_dir / file.filename
        with open(dest, "wb") as f:
            shutil.copyfileobj(file.file, f)
        src = str(dest)

    if not src:
        return JSONResponse({"error": "Isi link video atau upload file."}, status_code=400)

    watermark = None
    if watermark_type == "image" and watermark_image is not None and watermark_image.filename:
        ext = Path(watermark_image.filename).suffix.lower()
        if ext not in IMAGE_EXTS:
            return JSONResponse({"error": f"Format gambar tidak didukung: {ext}"}, status_code=400)
        wm_dir = WORK_ROOT / "watermarks" / uuid.uuid4().hex[:8]
        wm_dir.mkdir(parents=True, exist_ok=True)
        wm_dest = wm_dir / f"logo{ext}"
        with open(wm_dest, "wb") as f:
            shutil.copyfileobj(watermark_image.file, f)
        watermark = {
            "type": "image", "image_path": str(wm_dest), "position": watermark_position,
            "opacity": watermark_opacity, "scale": watermark_scale,
        }
    elif watermark_type == "text" and watermark_text.strip():
        watermark = {
            "type": "text", "text": watermark_text.strip(), "color": watermark_color,
            "position": watermark_position, "opacity": watermark_opacity,
        }

    subtitle_style = None
    if not no_captions:
        subtitle_style = {
            "font": subtitle_font, "size": subtitle_size, "color": subtitle_color,
            "outline_color": subtitle_outline_color, "position": subtitle_position,
            "bold": subtitle_bold, "box": subtitle_box, "box_color": subtitle_box_color,
        }

    hook = {"enabled": True, "duration": hook_duration} if hook_enabled else None

    job_id = jobs.start(src, count, watermark, subtitle_style, no_captions, hook, keep_source)
    return {"job_id": job_id}


@app.get("/api/jobs")
async def job_history():
    return jobs.list_all()


@app.get("/api/subtitle-presets")
async def subtitle_presets():
    return subtitle.PRESETS


@app.get("/api/jobs/{job_id}")
async def job_status(job_id: str):
    job = jobs.get(job_id)
    if job is None:
        return JSONResponse({"error": "Job tidak ditemukan"}, status_code=404)
    return job


@app.get("/api/jobs/{job_id}/clips/{index}/edit-state")
def edit_state(job_id: str, index: int):
    res = jobs.edit_state(job_id, index)
    return JSONResponse(res, status_code=400) if "error" in res else res


@app.get("/api/jobs/{job_id}/clips/{index}/preview")
def clip_preview(job_id: str, index: int):
    try:
        path = jobs.preview_path(job_id, index)
    except Exception as e:  # noqa: BLE001
        return JSONResponse({"error": str(e)[-300:]}, status_code=500)
    if path is None:
        return JSONResponse({"error": "Klip tidak ditemukan."}, status_code=404)
    return FileResponse(path, media_type="video/mp4", headers={"Cache-Control": "no-store"})


@app.get("/api/jobs/{job_id}/clips/{index}/music")
def clip_music(job_id: str, index: int):
    path = jobs.music_path(job_id, index)
    if path is None:
        return JSONResponse({"error": "Tidak ada musik."}, status_code=404)
    return FileResponse(path, headers={"Cache-Control": "no-store"})


@app.post("/api/jobs/{job_id}/clips/{index}/edit")
def edit_clip(
    job_id: str,
    index: int,
    captions: bool = Form(True),
    subtitle_font: str = Form("Arial"),
    subtitle_size: int = Form(64),
    subtitle_color: str = Form("#FFFFFF"),
    subtitle_outline_color: str = Form("#000000"),
    subtitle_position: str = Form("bottom"),
    subtitle_bold: bool = Form(True),
    subtitle_box: bool = Form(False),
    subtitle_box_color: str = Form("#000000"),
    subtitle_x: Optional[float] = Form(None),
    subtitle_y: Optional[float] = Form(None),
    trim_start: float = Form(0.0),
    trim_end: float = Form(0.0),
    hook_enabled: bool = Form(False),
    hook_duration: float = Form(5.0),
    music: Optional[UploadFile] = None,
    remove_music: bool = Form(False),
    music_volume: float = Form(0.25),
    voice_volume: float = Form(1.0),
    music_fade: float = Form(0.0),
    music_offset: float = Form(0.0),
):
    # Sync def -> dijalankan di threadpool, jadi render ffmpeg tidak memblokir server.
    music_path = None
    music_name = None
    if music is not None and music.filename:
        ext = Path(music.filename).suffix.lower()
        if ext not in AUDIO_EXTS:
            return JSONResponse({"error": f"Format musik tidak didukung: {ext}"}, status_code=400)
        m_dir = WORK_ROOT / "music" / uuid.uuid4().hex[:8]
        m_dir.mkdir(parents=True, exist_ok=True)
        music_path = m_dir / f"musik{ext}"
        music_name = Path(music.filename).name
        with open(music_path, "wb") as f:
            shutil.copyfileobj(music.file, f)
    style = {
        "font": subtitle_font, "size": subtitle_size, "color": subtitle_color,
        "outline_color": subtitle_outline_color, "position": subtitle_position,
        "bold": subtitle_bold, "box": subtitle_box, "box_color": subtitle_box_color,
        "pos_x": subtitle_x, "pos_y": subtitle_y,
    }
    params = {
        "captions": captions, "subtitle_style": style, "trim_start": trim_start,
        "trim_end": trim_end, "hook_enabled": hook_enabled, "hook_duration": hook_duration,
        "remove_music": remove_music, "music_volume": music_volume, "voice_volume": voice_volume,
        "music_fade": music_fade, "music_offset": music_offset,
    }
    res = jobs.edit_clip(job_id, index, params, music_path, music_name)
    if music_path:
        shutil.rmtree(music_path.parent, ignore_errors=True)
    if "error" in res:
        return JSONResponse(res, status_code=400)
    return res


@app.post("/api/jobs/{job_id}/cancel")
async def cancel_job(job_id: str):
    ok = jobs.cancel(job_id)
    if not ok:
        return JSONResponse({"error": "Job tidak ditemukan atau sudah selesai"}, status_code=404)
    return {"ok": True}


@app.delete("/api/jobs/{job_id}")
async def delete_job(job_id: str):
    ok = jobs.delete(job_id)
    if not ok:
        return JSONResponse({"error": "Job tidak ditemukan atau masih berjalan"}, status_code=400)
    return {"ok": True}


@app.delete("/api/jobs")
async def clear_finished():
    n = jobs.clear_finished()
    return {"removed": n}


app.mount("/clips", StaticFiles(directory=str(OUTPUT_ROOT)), name="clips")
app.mount("/", StaticFiles(directory=str(WEB_DIR), html=True), name="web")


def main() -> None:
    import uvicorn
    port = 8743
    url = f"http://127.0.0.1:{port}"
    print(f"ClipStash jalan di {url}")
    try:
        webbrowser.open(url)
    except Exception:  # noqa: BLE001
        pass
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")


if __name__ == "__main__":
    main()
