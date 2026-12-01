import { Loader2, Music, Play, RotateCcw, SlidersHorizontal, Wand2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  clipMusicUrl,
  clipPreviewUrl,
  editClip,
  getEditState,
  getSubtitlePresets,
  type CaptionLine,
  type ClipResult,
  type EditState,
  type Job,
  type SubtitlePosition,
  type SubtitlePreset,
  type SubtitleStyleParams,
} from '../lib/api'

const FONTS = ['Arial', 'Arial Black', 'Helvetica', 'Impact', 'Georgia', 'Verdana', 'Courier New', 'Times New Roman']
const POSITIONS: [SubtitlePosition, string][] = [
  ['top', 'Atas'],
  ['middle', 'Tengah'],
  ['bottom', 'Bawah'],
]
type Panel = 'subtitle' | 'music' | 'trim'

function pill(on: boolean) {
  return `h-10 rounded-lg px-3.5 text-[13px] font-semibold transition-colors ${
    on ? 'border border-accent bg-accent text-ink' : 'border border-line-strong bg-bg text-fg hover:border-accent'
  }`
}

const fmt = (s: number) => `${s.toFixed(1)}s`

/** Titik tengah teks (pecahan 0..1) untuk posisi preset, mengikuti margin yang dipakai ASS di backend. */
function presetCenter(position: SubtitlePosition, size: number): [number, number] {
  const edge = (160 + size * 0.6) / 1920
  return [0.5, position === 'top' ? edge : position === 'middle' ? 0.5 : 1 - edge]
}

function fromServer(st: EditState['state']['subtitle_style']): SubtitleStyleParams {
  return {
    font: st.font,
    size: st.size,
    color: st.color,
    outlineColor: st.outline_color,
    position: st.position,
    bold: st.bold,
    box: st.box,
    boxColor: st.box_color,
    posX: st.pos_x,
    posY: st.pos_y,
  }
}

function ClipEditPanel({
  jobId,
  clip,
  onSaved,
}: {
  jobId: string
  clip: ClipResult
  onSaved: (c: ClipResult) => void
}) {
  const [data, setData] = useState<EditState | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [presets, setPresets] = useState<SubtitlePreset[]>([])
  const [presetId, setPresetId] = useState<string | null>(null)

  const [captions, setCaptions] = useState(true)
  const [style, setStyle] = useState<SubtitleStyleParams | null>(null)
  const [trimStart, setTrimStart] = useState(0)
  const [trimEnd, setTrimEnd] = useState(0)
  const [hookEnabled, setHookEnabled] = useState(false)
  const [hookDur, setHookDur] = useState(5)
  const [music, setMusic] = useState<File | null>(null)
  const [hasMusic, setHasMusic] = useState(false)
  const [musicName, setMusicName] = useState<string | null>(null)
  const [removeMusic, setRemoveMusic] = useState(false)
  const [musicVol, setMusicVol] = useState(25)
  const [voiceVol, setVoiceVol] = useState(100)
  const [fade, setFade] = useState(0)
  const [offset, setOffset] = useState(0)

  const [panel, setPanel] = useState<Panel>('subtitle')
  const [view, setView] = useState<'preview' | 'result'>('preview')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [version, setVersion] = useState(0) // naik setiap simpan: paksa muat ulang musik/hasil

  const init = useCallback((d: EditState) => {
    const s = d.state
    setData(d)
    setCaptions(s.captions && d.editable)
    setStyle(fromServer(s.subtitle_style))
    setPresetId(null)
    setTrimStart(s.trim_start)
    setTrimEnd(s.trim_end)
    setHookEnabled(s.hook_enabled)
    setHookDur(s.hook_duration)
    setMusic(null)
    setHasMusic(d.has_music)
    setMusicName(s.music_name)
    setRemoveMusic(false)
    setMusicVol(Math.round(s.music_volume * 100))
    setVoiceVol(Math.round(s.voice_volume * 100))
    setFade(s.music_fade)
    setOffset(s.music_offset)
  }, [])

  useEffect(() => {
    let off = false
    getEditState(jobId, clip.index).then((r) => {
      if (off) return
      if ('error' in r) setLoadError(r.error)
      else init(r)
    })
    getSubtitlePresets().then((p) => !off && setPresets(p))
    return () => {
      off = true
    }
  }, [jobId, clip.index, init])

  // ---- pratinjau: video polos + teks yang bisa digeser + audio musik yang disinkronkan
  const frameRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const audioRef = useRef<HTMLAudioElement>(null)
  const [frameH, setFrameH] = useState(480)
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [dragging, setDragging] = useState(false)
  const orig = data?.orig_duration ?? 0

  useEffect(() => {
    const el = frameRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setFrameH(el.getBoundingClientRect().height))
    ro.observe(el)
    return () => ro.disconnect()
  }, [data, view])

  const musicBlob = useMemo(() => (music ? URL.createObjectURL(music) : null), [music])
  useEffect(
    () => () => {
      if (musicBlob) URL.revokeObjectURL(musicBlob)
    },
    [musicBlob],
  )
  const musicSrc = musicBlob ?? (hasMusic && !removeMusic ? `${clipMusicUrl(jobId, clip.index)}?v=${version}` : null)

  useEffect(() => {
    if (videoRef.current) videoRef.current.volume = Math.min(1, voiceVol / 100)
    if (audioRef.current) audioRef.current.volume = Math.min(1, musicVol / 100)
  }, [voiceVol, musicVol, musicSrc, view])

  function syncAudio() {
    const v = videoRef.current
    const a = audioRef.current
    if (!v || !a) return
    a.currentTime = offset + Math.max(0, v.currentTime - trimStart)
  }

  function onTimeUpdate() {
    const v = videoRef.current
    if (!v) return
    const endAt = orig - trimEnd
    if (v.currentTime >= endAt - 0.03) {
      v.pause()
      v.currentTime = trimStart
    } else if (v.currentTime < trimStart - 0.03) {
      v.currentTime = trimStart
    }
    setT(v.currentTime)
  }

  function playRange() {
    const v = videoRef.current
    if (!v) return
    v.currentTime = trimStart
    void v.play()
  }

  const activeLine: CaptionLine | undefined = data?.lines.find((l) => t >= l.start && t < l.end)
  const shownText = activeLine?.text ?? (!playing ? (data?.lines[0]?.text ?? 'Contoh teks subtitle') : '')
  const ghost = !activeLine

  function effectivePos(s: SubtitleStyleParams): [number, number] {
    return s.posX != null && s.posY != null ? [s.posX, s.posY] : presetCenter(s.position, s.size)
  }

  function startDrag(e: React.PointerEvent) {
    if (!style) return
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    setDragging(true)
  }

  function onDrag(e: React.PointerEvent) {
    if (!dragging || !style || !frameRef.current) return
    const r = frameRef.current.getBoundingClientRect()
    // Batasi supaya seluruh teks tetap di dalam bingkai (ukuran teks diukur langsung).
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const hw = Math.min(0.5, box.width / r.width / 2)
    const hh = Math.min(0.5, box.height / r.height / 2)
    let x = (e.clientX - r.left) / r.width
    const y = (e.clientY - r.top) / r.height
    x = Math.abs(x - 0.5) < 0.03 ? 0.5 : x // tarik ke tengah
    setStyle({
      ...style,
      posX: Math.min(1 - hw, Math.max(hw, x)),
      posY: Math.min(1 - hh, Math.max(hh, y)),
    })
    setPresetId(null)
  }

  function applyPreset(p: SubtitlePreset) {
    if (!style) return
    setPresetId(p.id)
    setStyle({
      ...style,
      font: p.style.font,
      size: p.style.size,
      color: p.style.color,
      outlineColor: p.style.outline_color,
      position: p.style.position,
      bold: p.style.bold,
      box: p.style.box,
      boxColor: p.style.box_color,
      posX: null,
      posY: null,
    })
  }

  async function apply() {
    if (!style) return
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      const res = await editClip(jobId, clip.index, {
        captions,
        subtitleStyle: style,
        music,
        removeMusic,
        musicVolume: musicVol / 100,
        voiceVolume: voiceVol / 100,
        musicFade: fade,
        musicOffset: offset,
        trimStart,
        trimEnd,
        hookEnabled,
        hookDuration: hookDur,
      })
      if ('error' in res) {
        setError(res.error)
        return
      }
      onSaved(res)
      setSaved(true)
      setVersion((v) => v + 1)
      if (music) {
        setHasMusic(true)
        setMusicName(music.name)
        setMusic(null)
      } else if (removeMusic) {
        setHasMusic(false)
        setMusicName(null)
        setRemoveMusic(false)
      }
      setView('result')
    } catch {
      setError('Gagal menghubungi server.')
    } finally {
      setBusy(false)
    }
  }

  if (loadError) return <p className="text-sm text-red-400">{loadError}</p>
  if (!data || !style)
    return (
      <div className="flex items-center gap-2 text-sm text-muted">
        <Loader2 size={16} className="animate-spin" /> Menyiapkan editor…
      </div>
    )

  const scale = frameH / 1920
  const [cx, cy] = effectivePos(style)
  const free = style.posX != null && style.posY != null
  const resultDur = orig - trimStart - trimEnd
  const currentMusicName = music?.name ?? (hasMusic && !removeMusic ? musicName : null)

  const rangeCls = 'w-full accent-accent'
  const set = (patch: Partial<SubtitleStyleParams>) => {
    setStyle({ ...style, ...patch })
    setPresetId(null)
  }
  const setPos = (x: number, y: number) => set({ posX: x, posY: y })

  return (
    <div className="flex flex-col gap-6 lg:flex-row">
      {/* Pratinjau */}
      <div className="flex shrink-0 flex-col items-center gap-3 lg:w-[320px]">
        <div className="flex gap-1.5 self-stretch rounded-xl bg-raised p-1">
          {(['preview', 'result'] as const).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              aria-pressed={view === v}
              className={`h-9 flex-1 rounded-lg text-[13px] font-semibold ${
                view === v ? 'bg-accent text-ink' : 'text-muted hover:text-fg'
              }`}
            >
              {v === 'preview' ? 'Pratinjau langsung' : 'Hasil render'}
            </button>
          ))}
        </div>

        <div
          ref={frameRef}
          className="relative aspect-9/16 w-full max-w-[300px] overflow-hidden rounded-[10px] bg-black select-none"
        >
          {view === 'preview' ? (
            <>
              <video
                ref={videoRef}
                src={clipPreviewUrl(jobId, clip.index)}
                controls
                playsInline
                preload="auto"
                onTimeUpdate={onTimeUpdate}
                onPlay={() => {
                  setPlaying(true)
                  const v = videoRef.current
                  if (v && (v.currentTime < trimStart || v.currentTime >= orig - trimEnd - 0.05)) v.currentTime = trimStart
                  syncAudio()
                  void audioRef.current?.play().catch(() => {})
                }}
                onPause={() => {
                  setPlaying(false)
                  audioRef.current?.pause()
                }}
                onSeeked={syncAudio}
                className="size-full object-cover"
              />
              {musicSrc && <audio ref={audioRef} src={musicSrc} loop preload="auto" />}
              {captions && (
                <div className="pointer-events-none absolute inset-0">
                  {dragging && <div className="absolute inset-y-0 left-1/2 w-px bg-accent/60" />}
                  {shownText && (
                    <div
                      onPointerDown={startDrag}
                      onPointerMove={onDrag}
                      onPointerUp={() => setDragging(false)}
                      onPointerCancel={() => setDragging(false)}
                      title="Geser untuk memindahkan subtitle"
                      className={`pointer-events-auto absolute cursor-grab text-center touch-none ${
                        dragging ? 'cursor-grabbing outline-2 outline-dashed outline-accent' : 'hover:outline-1 hover:outline-dashed hover:outline-accent'
                      }`}
                      style={{
                        left: `${cx * 100}%`,
                        top: `${cy * 100}%`,
                        transform: 'translate(-50%, -50%)',
                        width: 'max-content',
                        maxWidth: '89%',
                        opacity: ghost ? 0.7 : 1,
                        fontFamily: style.font,
                        fontWeight: style.bold ? 700 : 400,
                        fontSize: style.size * scale,
                        lineHeight: 1.15,
                        color: style.color,
                        padding: style.box ? 18 * scale : 0,
                        background: style.box ? style.boxColor : undefined,
                        WebkitTextStroke: style.box ? undefined : `${10 * scale}px ${style.outlineColor}`,
                        paintOrder: 'stroke fill',
                      }}
                    >
                      {shownText}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <video
              key={clip.url}
              src={clip.url}
              controls
              playsInline
              preload="auto"
              className="size-full object-cover"
            />
          )}
        </div>
        <p className="text-center text-xs text-muted">
          {view === 'preview'
            ? captions
              ? 'Geser teks di video untuk mengatur posisinya. Pratinjau memakai video polos; hook & watermark baru terlihat di hasil render.'
              : 'Subtitle dimatikan.'
            : `Hasil render terakhir · ${fmt(clip.end - clip.start)}`}
        </p>
      </div>

      {/* Kontrol */}
      <div className="flex min-w-0 flex-1 flex-col gap-5">
        <div className="flex gap-1.5 rounded-xl bg-raised p-1" role="tablist">
          {(
            [
              ['subtitle', 'Subtitle'],
              ['music', 'Musik'],
              ['trim', 'Potong & hook'],
            ] as [Panel, string][]
          ).map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={panel === k}
              onClick={() => setPanel(k)}
              className={`h-10 flex-1 rounded-lg text-sm font-semibold ${
                panel === k ? 'bg-accent text-ink' : 'text-muted hover:text-fg'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {panel === 'subtitle' && (
          <section className="flex flex-col gap-5">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={captions}
                disabled={!data.editable}
                onChange={(e) => setCaptions(e.target.checked)}
                className="size-4 accent-accent"
              />
              Tampilkan subtitle
              {!data.editable && <span className="text-xs text-muted">(klip dibuat tanpa caption)</span>}
            </label>

            {captions && (
              <>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {presets.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applyPreset(p)}
                      aria-pressed={presetId === p.id}
                      className={`flex h-12 items-center justify-center rounded-[10px] bg-bg text-xs font-medium ${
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
                        onClick={() => set({ position: k, posX: null, posY: null })}
                        aria-pressed={!free && style.position === k}
                        className={pill(!free && style.position === k)}
                      >
                        {label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setPos(0.5, cy)}
                      className="h-10 rounded-lg border border-line-strong bg-bg px-3.5 text-[13px] font-semibold hover:border-accent"
                    >
                      Rata tengah
                    </button>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="flex flex-col gap-1.5">
                      <span className="eyebrow">Horizontal · {Math.round(cx * 100)}%</span>
                      <input
                        type="range"
                        min={5}
                        max={95}
                        value={Math.round(cx * 100)}
                        onChange={(e) => setPos(Number(e.target.value) / 100, cy)}
                        className={rangeCls}
                      />
                    </label>
                    <label className="flex flex-col gap-1.5">
                      <span className="eyebrow">Vertikal · {Math.round(cy * 100)}%</span>
                      <input
                        type="range"
                        min={5}
                        max={95}
                        value={Math.round(cy * 100)}
                        onChange={(e) => setPos(cx, Number(e.target.value) / 100)}
                        className={rangeCls}
                      />
                    </label>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-2">
                    <span className="eyebrow">Font</span>
                    <select
                      value={style.font}
                      onChange={(e) => set({ font: e.target.value })}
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
                      onChange={(e) => set({ size: Number(e.target.value) })}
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
                      onChange={(e) => set({ color: e.target.value })}
                      className="h-9 w-11 cursor-pointer rounded-lg border border-line-strong bg-bg p-1"
                    />
                  </label>
                  {!style.box && (
                    <label className="flex items-center gap-2">
                      Garis tepi
                      <input
                        type="color"
                        value={style.outlineColor}
                        onChange={(e) => set({ outlineColor: e.target.value })}
                        className="h-9 w-11 cursor-pointer rounded-lg border border-line-strong bg-bg p-1"
                      />
                    </label>
                  )}
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={style.bold}
                      onChange={(e) => set({ bold: e.target.checked })}
                      className="size-4 accent-accent"
                    />
                    Tebal
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={style.box}
                      onChange={(e) => set({ box: e.target.checked })}
                      className="size-4 accent-accent"
                    />
                    Kotak latar
                  </label>
                  {style.box && (
                    <input
                      type="color"
                      value={style.boxColor}
                      onChange={(e) => set({ boxColor: e.target.value })}
                      className="h-9 w-11 cursor-pointer rounded-lg border border-line-strong bg-bg p-1"
                      aria-label="Warna kotak"
                    />
                  )}
                </div>
              </>
            )}
          </section>
        )}

        {panel === 'music' && (
          <section className="flex flex-col gap-4">
            <input
              id="editor-music"
              type="file"
              accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg,.flac"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) {
                  setMusic(f)
                  setRemoveMusic(false)
                }
                e.target.value = ''
              }}
            />
            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor="editor-music"
                className="flex h-11 cursor-pointer items-center gap-2 rounded-[10px] border border-dashed border-line-strong px-4 text-sm hover:border-accent"
              >
                <Music size={16} /> {currentMusicName ? 'Ganti musik' : 'Pilih file musik'}
              </label>
              {currentMusicName && (
                <span className="flex min-w-0 items-center gap-2 text-sm text-muted">
                  <span className="truncate">{currentMusicName}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setMusic(null)
                      setRemoveMusic(true)
                    }}
                    aria-label="Hapus musik"
                    className="hover:text-fg"
                  >
                    <X size={14} />
                  </button>
                </span>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2">
                <span className="eyebrow">Volume suara asli · {voiceVol}%</span>
                <input type="range" min={0} max={150} value={voiceVol} onChange={(e) => setVoiceVol(Number(e.target.value))} className={rangeCls} />
              </label>
              <label className="flex flex-col gap-2">
                <span className="eyebrow">Volume musik · {musicVol}%</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={musicVol}
                  disabled={!currentMusicName}
                  onChange={(e) => setMusicVol(Number(e.target.value))}
                  className={`${rangeCls} disabled:opacity-40`}
                />
              </label>
              <label className="flex flex-col gap-2">
                <span className="eyebrow">Mulai dari detik ke-{offset} di lagu</span>
                <input
                  type="range"
                  min={0}
                  max={120}
                  step={1}
                  value={offset}
                  disabled={!currentMusicName}
                  onChange={(e) => setOffset(Number(e.target.value))}
                  className={`${rangeCls} disabled:opacity-40`}
                />
              </label>
              <label className="flex flex-col gap-2">
                <span className="eyebrow">Fade in/out · {fade}s</span>
                <input
                  type="range"
                  min={0}
                  max={5}
                  step={0.5}
                  value={fade}
                  disabled={!currentMusicName}
                  onChange={(e) => setFade(Number(e.target.value))}
                  className={`${rangeCls} disabled:opacity-40`}
                />
              </label>
            </div>
            <p className="text-xs text-muted">
              Musik diulang otomatis kalau lebih pendek dari klip. Pratinjau memutar musik bersama video; fade baru
              terdengar di hasil render. Volume suara asli di atas 100% hanya berlaku di hasil render.
            </p>
          </section>
        )}

        {panel === 'trim' && (
          <section className="flex flex-col gap-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2">
                <span className="eyebrow">Potong awal · {fmt(trimStart)}</span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, Math.floor((orig - trimEnd - 1) * 10) / 10)}
                  step={0.1}
                  value={trimStart}
                  onChange={(e) => {
                    const v = Number(e.target.value)
                    setTrimStart(v)
                    if (videoRef.current) videoRef.current.currentTime = v
                  }}
                  className={rangeCls}
                />
              </label>
              <label className="flex flex-col gap-2">
                <span className="eyebrow">Potong akhir · {fmt(trimEnd)}</span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, Math.floor((orig - trimStart - 1) * 10) / 10)}
                  step={0.1}
                  value={trimEnd}
                  onChange={(e) => {
                    const v = Number(e.target.value)
                    setTrimEnd(v)
                    if (videoRef.current) videoRef.current.currentTime = Math.max(trimStart, orig - v - 0.5)
                  }}
                  className={rangeCls}
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="text-muted">
                Durasi hasil: <b className="text-fg">{fmt(resultDur)}</b> dari {fmt(orig)}
              </span>
              <button
                type="button"
                onClick={() => {
                  setView('preview')
                  setTimeout(playRange, 50)
                }}
                className="flex h-10 items-center gap-1.5 rounded-lg border border-line-strong bg-bg px-3.5 text-[13px] font-semibold hover:border-accent"
              >
                <Play size={14} /> Putar bagian ini
              </button>
              {(trimStart > 0 || trimEnd > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setTrimStart(0)
                    setTrimEnd(0)
                  }}
                  className="text-[13px] font-semibold text-muted hover:text-fg"
                >
                  Reset potongan
                </button>
              )}
            </div>
            <p className="text-xs text-muted">
              Pemotongan dihitung dari klip asli, jadi bisa dilebarkan lagi kapan saja. Subtitle ikut menyesuaikan.
            </p>

            <div className="flex flex-col gap-3 border-t border-line pt-5">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={hookEnabled}
                  onChange={(e) => setHookEnabled(e.target.checked)}
                  className="size-4 accent-accent"
                />
                Hook: ulang momen puncak di awal klip
              </label>
              {hookEnabled && (
                <label className="flex flex-col gap-2">
                  <span className="eyebrow">Durasi hook · {hookDur}s</span>
                  <input
                    type="range"
                    min={2}
                    max={10}
                    step={1}
                    value={hookDur}
                    onChange={(e) => setHookDur(Number(e.target.value))}
                    className={rangeCls}
                  />
                </label>
              )}
            </div>
          </section>
        )}

        <div className="mt-auto flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4">
          {error && <p className="mr-auto text-sm text-red-400">{error}</p>}
          {saved && !error && <p className="mr-auto text-sm text-accent-ink">Klip diperbarui — lihat di "Hasil render".</p>}
          <button
            onClick={() => {
              void getEditState(jobId, clip.index).then((r) => 'error' in r || init(r))
              setError(null)
              setSaved(false)
            }}
            disabled={busy}
            className="flex h-11 items-center gap-1.5 rounded-[10px] border border-line-strong px-4 text-sm font-semibold hover:bg-raised disabled:opacity-40"
          >
            <RotateCcw size={14} /> Kembalikan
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

export function EditorTab({
  job,
  doneJobs,
  index,
  onSelectJob,
  onSelectIndex,
  onSaved,
}: {
  job: Job | null
  doneJobs: Job[]
  index: number
  onSelectJob: (id: string) => void
  onSelectIndex: (i: number) => void
  onSaved: (jobId: string, c: ClipResult) => void
}) {
  const clip = job?.state === 'done' ? (job.clips.find((c) => c.index === index) ?? job.clips[0]) : undefined

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="flex items-center gap-2.5 font-display text-2xl font-bold tracking-tight">
          <SlidersHorizontal size={22} className="text-accent-ink" /> Editor klip
        </h1>
        <p className="text-sm text-muted">Atur posisi &amp; gaya subtitle, tambah musik, potong, dan hook — lalu render ulang.</p>
      </div>

      {!clip || !job ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-5">
          <p className="text-sm text-muted">
            {doneJobs.length === 0
              ? 'Belum ada job selesai. Buat klip dulu, lalu edit di sini.'
              : 'Pilih job selesai untuk diedit (atau pilih dari Riwayat di kiri).'}
          </p>
          <div className="flex flex-wrap gap-2">
            {doneJobs.map((j) => (
              <button
                key={j.job_id}
                onClick={() => onSelectJob(j.job_id)}
                className="h-10 max-w-full truncate rounded-lg border border-line-strong bg-bg px-3.5 text-[13px] font-semibold hover:border-accent"
              >
                {j.title ?? j.source} · {j.clips.length} klip
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="max-w-full truncate text-sm font-semibold">{job.title ?? job.source}</span>
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Pilih klip">
              {job.clips.map((c) => (
                <button
                  key={c.index}
                  role="tab"
                  aria-selected={c.index === clip.index}
                  onClick={() => onSelectIndex(c.index)}
                  className={pill(c.index === clip.index)}
                >
                  Klip {c.index}
                </button>
              ))}
            </div>
          </div>
          <div className="rounded-2xl border border-line bg-surface p-5">
            <ClipEditPanel
              key={`${job.job_id}:${clip.index}`}
              jobId={job.job_id}
              clip={clip}
              onSaved={(c) => onSaved(job.job_id, c)}
            />
          </div>
        </>
      )}
    </section>
  )
}
