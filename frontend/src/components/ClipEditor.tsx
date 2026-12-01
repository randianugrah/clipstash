import { Loader2, Music, Wand2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
  editClip,
  getSubtitlePresets,
  type ClipResult,
  type SubtitlePosition,
  type SubtitlePreset,
  type SubtitleStyleParams,
} from '../lib/api'

const DEFAULT_STYLE: SubtitleStyleParams = {
  font: 'Arial',
  size: 64,
  color: '#FFFFFF',
  outlineColor: '#000000',
  position: 'bottom',
  bold: true,
  box: false,
  boxColor: '#000000',
}

const POSITIONS: [SubtitlePosition, string][] = [
  ['top', 'Atas'],
  ['middle', 'Tengah'],
  ['bottom', 'Bawah'],
]

const FONTS = ['Arial', 'Arial Black', 'Helvetica', 'Impact', 'Georgia', 'Verdana', 'Courier New', 'Times New Roman']

function pill(on: boolean) {
  return `h-10 rounded-lg px-3.5 text-[13px] font-semibold transition-colors ${
    on ? 'border border-accent bg-accent text-ink' : 'border border-line-strong bg-bg text-fg hover:border-accent'
  }`
}

export function ClipEditor({
  jobId,
  clip,
  onClose,
  onSaved,
}: {
  jobId: string
  clip: ClipResult
  onClose: () => void
  onSaved: (c: ClipResult) => void
}) {
  const [presets, setPresets] = useState<SubtitlePreset[]>([])
  const [presetId, setPresetId] = useState<string | null>(null)
  const [style, setStyle] = useState<SubtitleStyleParams>(DEFAULT_STYLE)
  const [captions, setCaptions] = useState(clip.editable)
  const [music, setMusic] = useState<File | null>(null)
  const [musicVol, setMusicVol] = useState(25)
  const [voiceVol, setVoiceVol] = useState(100)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const musicInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    getSubtitlePresets().then(setPresets)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  function applyPreset(p: SubtitlePreset) {
    setPresetId(p.id)
    setStyle({
      font: p.style.font,
      size: p.style.size,
      color: p.style.color,
      outlineColor: p.style.outline_color,
      position: p.style.position,
      bold: p.style.bold,
      box: p.style.box,
      boxColor: p.style.box_color,
    })
  }

  async function apply() {
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      const res = await editClip(jobId, clip.index, {
        captions,
        subtitleStyle: style,
        music,
        musicVolume: musicVol / 100,
        voiceVolume: voiceVol / 100,
      })
      if ('error' in res) setError(res.error)
      else {
        onSaved(res)
        setSaved(true)
      }
    } catch {
      setError('Gagal menghubungi server.')
    } finally {
      setBusy(false)
    }
  }

  // Pratinjau teks mengikuti gaya terpilih (ukuran dihitung relatif ke bingkai 1080x1920).
  const previewScale = 0.17
  const alignCls =
    style.position === 'top' ? 'justify-start pt-[8%]' : style.position === 'middle' ? 'justify-center' : 'justify-end pb-[8%]'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Edit klip"
      onClick={() => !busy && onClose()}
    >
      <div
        className="flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-line bg-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="font-display text-lg font-semibold">Edit klip #{clip.index}</h2>
          <button
            onClick={onClose}
            disabled={busy}
            aria-label="Tutup"
            className="flex size-10 items-center justify-center rounded-[10px] text-muted hover:bg-raised hover:text-fg disabled:opacity-40"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-6 overflow-y-auto p-5 md:flex-row">
          <div className="flex shrink-0 flex-col items-center gap-3 md:w-60">
            <div className="relative aspect-9/16 w-full max-w-60 overflow-hidden rounded-[10px] bg-black">
              <video key={clip.url} src={clip.url} controls preload="metadata" className="size-full object-cover" />
            </div>
            {captions && (
              <div className="flex w-full flex-col gap-1.5">
                <span className="eyebrow">Pratinjau gaya</span>
                <div className={`flex aspect-9/16 w-24 flex-col items-center self-center rounded-lg bg-bg ${alignCls}`}>
                  <span
                    className="rounded px-1 leading-tight"
                    style={{
                      fontFamily: style.font,
                      fontWeight: style.bold ? 700 : 500,
                      fontSize: style.size * previewScale * 0.5,
                      color: style.color,
                      background: style.box ? style.boxColor : undefined,
                      textShadow: style.box ? undefined : `0 1px 0 ${style.outlineColor}, 0 0 2px ${style.outlineColor}`,
                    }}
                  >
                    Contoh teks
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-6">
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold">Subtitle</h3>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={captions}
                    disabled={!clip.editable}
                    onChange={(e) => setCaptions(e.target.checked)}
                    className="size-4 accent-accent"
                  />
                  Tampilkan subtitle
                </label>
              </div>
              {!clip.editable && (
                <p className="text-xs text-muted">Klip ini dibuat tanpa caption, jadi tidak ada teks untuk diedit.</p>
              )}
              {captions && (
                <>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {presets.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applyPreset(p)}
                        aria-pressed={presetId === p.id}
                        className={`flex h-14 items-center justify-center rounded-[10px] bg-bg text-xs font-medium ${
                          presetId === p.id ? 'border-2 border-accent' : 'border border-line-strong hover:border-accent'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-col gap-2">
                    <span className="eyebrow">Posisi</span>
                    <div className="flex flex-wrap gap-1.5">
                      {POSITIONS.map(([k, label]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setStyle({ ...style, position: k })}
                          aria-pressed={style.position === k}
                          className={pill(style.position === k)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="flex flex-col gap-2">
                      <span className="eyebrow">Font</span>
                      <select
                        value={style.font}
                        onChange={(e) => setStyle({ ...style, font: e.target.value })}
                        className="h-10 rounded-lg border border-line-strong bg-bg px-2.5 text-sm outline-none focus:border-accent"
                      >
                        {FONTS.map((f) => (
                          <option key={f}>{f}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-2">
                      <span className="eyebrow">Ukuran · {style.size}</span>
                      <input
                        type="range"
                        min={32}
                        max={110}
                        value={style.size}
                        onChange={(e) => setStyle({ ...style, size: Number(e.target.value) })}
                        className="h-10 accent-accent"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-5 text-sm">
                    <label className="flex items-center gap-2">
                      Warna teks
                      <input
                        type="color"
                        value={style.color}
                        onChange={(e) => setStyle({ ...style, color: e.target.value })}
                        className="h-9 w-11 cursor-pointer rounded-lg border border-line-strong bg-bg p-1"
                      />
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={style.bold}
                        onChange={(e) => setStyle({ ...style, bold: e.target.checked })}
                        className="size-4 accent-accent"
                      />
                      Tebal
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={style.box}
                        onChange={(e) => setStyle({ ...style, box: e.target.checked })}
                        className="size-4 accent-accent"
                      />
                      Kotak latar
                    </label>
                    {style.box && (
                      <input
                        type="color"
                        value={style.boxColor}
                        onChange={(e) => setStyle({ ...style, boxColor: e.target.value })}
                        className="h-9 w-11 cursor-pointer rounded-lg border border-line-strong bg-bg p-1"
                        aria-label="Warna kotak"
                      />
                    )}
                  </div>
                </>
              )}
            </section>

            <section className="flex flex-col gap-3 border-t border-line pt-5">
              <h3 className="font-display text-base font-semibold">Musik latar</h3>
              <input
                ref={musicInput}
                type="file"
                accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg,.flac"
                className="hidden"
                onChange={(e) => setMusic(e.target.files?.[0] ?? null)}
              />
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => musicInput.current?.click()}
                  className="flex h-11 items-center gap-2 rounded-[10px] border border-dashed border-line-strong px-4 text-sm hover:border-accent"
                >
                  <Music size={16} /> {music ? 'Ganti musik' : 'Pilih file musik'}
                </button>
                {music && (
                  <span className="flex min-w-0 items-center gap-2 text-sm text-muted">
                    <span className="truncate">{music.name}</span>
                    <button type="button" onClick={() => setMusic(null)} aria-label="Hapus musik" className="hover:text-fg">
                      <X size={14} />
                    </button>
                  </span>
                )}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-2">
                  <span className="eyebrow">Volume suara asli · {voiceVol}%</span>
                  <input
                    type="range"
                    min={0}
                    max={150}
                    value={voiceVol}
                    onChange={(e) => setVoiceVol(Number(e.target.value))}
                    className="accent-accent"
                  />
                </label>
                <label className="flex flex-col gap-2">
                  <span className="eyebrow">Volume musik · {musicVol}%</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={musicVol}
                    disabled={!music}
                    onChange={(e) => setMusicVol(Number(e.target.value))}
                    className="accent-accent disabled:opacity-40"
                  />
                </label>
              </div>
              <p className="text-xs text-muted">Musik diulang otomatis kalau lebih pendek dari klip.</p>
            </section>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line px-5 py-4">
          {error && <p className="mr-auto text-sm text-red-400">{error}</p>}
          {saved && !error && <p className="mr-auto text-sm text-accent-ink">Klip diperbarui.</p>}
          <button
            onClick={onClose}
            disabled={busy}
            className="h-11 rounded-[10px] border border-line-strong px-5 text-sm font-semibold hover:bg-raised disabled:opacity-40"
          >
            Tutup
          </button>
          <button
            onClick={apply}
            disabled={busy}
            className="flex h-11 items-center gap-2 rounded-[10px] bg-accent px-5 text-sm font-bold text-ink hover:bg-accent-hover disabled:opacity-60"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}
            {busy ? 'Merender…' : 'Terapkan & render ulang'}
          </button>
        </div>
      </div>
    </div>
  )
}
