"""Bangun caption dari kata + timestamp (relatif ke awal klip): .ass untuk burn-in,
.srt sebagai file terpisah (bisa diupload manual ke platform yang mendukungnya)."""
from __future__ import annotations

from pathlib import Path

MAX_WORDS_PER_LINE = 7
MAX_SECONDS_PER_LINE = 2.5

# Alignment numpad ASS: 1-3 bawah, 4-6 tengah, 7-9 atas (kita selalu pakai kolom tengah: 2/5/8).
POSITION_ALIGN = {"bottom": 2, "middle": 5, "top": 8}
POSITION_MARGINV = {"bottom": 160, "middle": 0, "top": 160}

DEFAULT_STYLE = {
    "font": "Arial",
    "size": 64,
    "color": "#FFFFFF",
    "outline_color": "#000000",
    "position": "bottom",
    "bold": True,
    "box": False,
    "box_color": "#000000",
    # Posisi bebas (pecahan 0..1 dari lebar/tinggi bingkai, titik tengah teks). None = pakai `position`.
    "pos_x": None,
    "pos_y": None,
}

FONT_CHOICES = [
    "Arial", "Arial Black", "Helvetica", "Impact", "Georgia", "Verdana", "Courier New",
    "Times New Roman",
]

# Preset gaya caption ala video clipper populer (TikTok/Reels/Shorts) — satu sumber kebenaran
# dipakai backend (render) & frontend (pratinjau + isi form), diekspos lewat GET /api/subtitle-presets.
PRESETS = [
    {"id": "klasik", "label": "Klasik", "style": {
        "font": "Arial", "size": 64, "color": "#FFFFFF", "outline_color": "#000000",
        "position": "bottom", "bold": True, "box": False, "box_color": "#000000",
    }},
    {"id": "kotak-kuning", "label": "Kotak Kuning", "style": {
        "font": "Arial Black", "size": 56, "color": "#000000", "outline_color": "#000000",
        "position": "bottom", "bold": True, "box": True, "box_color": "#FFD400",
    }},
    {"id": "kotak-hijau", "label": "Kotak Hijau", "style": {
        "font": "Arial Black", "size": 56, "color": "#FFFFFF", "outline_color": "#000000",
        "position": "bottom", "bold": True, "box": True, "box_color": "#00C853",
    }},
    {"id": "neon-pink", "label": "Neon Pink", "style": {
        "font": "Impact", "size": 70, "color": "#FF2E92", "outline_color": "#000000",
        "position": "bottom", "bold": True, "box": False, "box_color": "#000000",
    }},
    {"id": "impact-atas", "label": "Impact Atas", "style": {
        "font": "Impact", "size": 80, "color": "#FFFFFF", "outline_color": "#000000",
        "position": "top", "bold": True, "box": False, "box_color": "#000000",
    }},
    {"id": "minimalis", "label": "Minimalis", "style": {
        "font": "Helvetica", "size": 42, "color": "#FFFFFF", "outline_color": "#000000",
        "position": "bottom", "bold": False, "box": False, "box_color": "#000000",
    }},
]


def _hex_to_ass(color: str) -> str:
    """'#RRGGBB' -> ASS '&H00BBGGRR' (alpha selalu 00/opaque)."""
    c = color.lstrip("#")
    if len(c) != 6:
        c = "FFFFFF"
    r, g, b = c[0:2], c[2:4], c[4:6]
    return f"&H00{b}{g}{r}".upper()


def _build_header(style: dict) -> str:
    s = {**DEFAULT_STYLE, **(style or {})}
    align = POSITION_ALIGN.get(s["position"], 2)
    marginv = POSITION_MARGINV.get(s["position"], 160)
    primary = _hex_to_ass(s["color"])
    bold = -1 if s["bold"] else 0

    if s["box"]:
        # BorderStyle 3 = kotak solid (BackColour jadi warna kotak), Outline = padding kotak.
        border_style, outline_w, shadow = 3, 18, 0
        outline_color = _hex_to_ass(s["box_color"])
        back_color = _hex_to_ass(s["box_color"])
    else:
        # BorderStyle 1 = teks + garis tepi (outline) klasik.
        border_style, outline_w, shadow = 1, 5, 0
        outline_color = _hex_to_ass(s["outline_color"])
        back_color = "&H00000000"

    return f"""[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,{s["font"]},{s["size"]},{primary},&H0000FFFF,{outline_color},{back_color},{bold},0,0,0,100,100,0,0,{border_style},{outline_w},{shadow},{align},60,60,{marginv},0

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""


def _group_lines(words: list[dict], clip_dur: float) -> list[tuple[float, float, str]]:
    """Kelompokkan kata jadi baris caption pendek (start, end, text) relatif ke awal klip."""
    lines: list[tuple[float, float, str]] = []
    group: list[dict] = []

    def flush():
        if not group:
            return
        text = " ".join(w["word"].strip() for w in group).strip()
        if text:
            start = max(0.0, group[0]["start"])
            end = min(clip_dur, group[-1]["end"])
            if end > start:
                lines.append((start, end, text))
        group.clear()

    for w in words:
        if group and (w["start"] - group[0]["start"] > MAX_SECONDS_PER_LINE
                      or len(group) >= MAX_WORDS_PER_LINE):
            flush()
        group.append(w)
    flush()
    return lines


def _fmt_ass_ts(t: float) -> str:
    t = max(0.0, t)
    h = int(t // 3600)
    m = int((t % 3600) // 60)
    s = t % 60
    return f"{h}:{m:02d}:{s:05.2f}"


def _fmt_srt_ts(t: float) -> str:
    t = max(0.0, t)
    h = int(t // 3600)
    m = int((t % 3600) // 60)
    s = int(t % 60)
    ms = round((t - int(t)) * 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def group_lines(words: list[dict], clip_dur: float) -> list[dict]:
    """Versi publik untuk pratinjau editor: [{start, end, text}]."""
    return [{"start": a, "end": b, "text": t} for a, b, t in _group_lines(words, clip_dur)]


def _pos_tag(style: dict | None) -> str:
    s = style or {}
    x, y = s.get("pos_x"), s.get("pos_y")
    if x is None or y is None:
        return ""
    x = round(min(max(float(x), 0.0), 1.0) * 1080)
    y = round(min(max(float(y), 0.0), 1.0) * 1920)
    return f"{{\\an5\\pos({x},{y})}}"


def build_ass(words: list[dict], clip_dur: float, out_path: Path, style: dict | None = None) -> Path:
    lines = _group_lines(words, clip_dur)
    tag = _pos_tag(style)
    body = []
    for start, end, text in lines:
        text = text.replace("{", "(").replace("}", ")")
        body.append(f"Dialogue: 0,{_fmt_ass_ts(start)},{_fmt_ass_ts(end)},Cap,,0,0,0,,{tag}{text}")
    out_path.write_text(_build_header(style or {}) + "\n".join(body) + "\n", encoding="utf-8")
    return out_path


def build_srt(words: list[dict], clip_dur: float, out_path: Path) -> Path:
    lines = _group_lines(words, clip_dur)
    body = []
    for i, (start, end, text) in enumerate(lines, 1):
        body.append(f"{i}\n{_fmt_srt_ts(start)} --> {_fmt_srt_ts(end)}\n{text}\n")
    out_path.write_text("\n".join(body), encoding="utf-8")
    return out_path


def plain_text(words: list[dict]) -> str:
    """Gabungan teks transkrip utuh satu klip — siap copy buat caption upload."""
    return " ".join(w["word"].strip() for w in words).strip()
