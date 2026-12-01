import { Link2, Loader2, Sparkles, Upload, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ClipGallery } from './components/ClipGallery'
import { EditorTab } from './components/EditorTab'
import { Header } from './components/Header'
import { HistorySidebar } from './components/HistorySidebar'
import { PositionPicker } from './components/PositionPicker'
import { ProgressPanel } from './components/ProgressPanel'
import {
  createJob,
  getSubtitlePresets,
  listJobs,
  type ClipResult,
  type HookParams,
  type Job,
  type SubtitlePosition,
  type SubtitlePreset,
  type SubtitleStyleParams,
  type WatermarkParams,
} from './lib/api'
import { useDarkMode } from './lib/useDarkMode'
import { useJob } from './lib/useJob'

const DEFAULT_SUBTITLE: SubtitleStyleParams = {
  font: 'Arial',
  size: 64,
  color: '#FFFFFF',
  outlineColor: '#000000',
  position: 'bottom',
  bold: true,
  box: false,
  boxColor: '#000000',
}

const DEFAULT_WATERMARK: WatermarkParams = {
  type: 'none',
  text: '',
  color: '#FFFFFF',
  position: 'top-right',
  opacity: 0.85,
  scale: 0.22,
  image: null,
}

function pill(on: boolean) {
  return `h-10 rounded-lg px-3.5 text-[13px] font-semibold transition-colors ${
    on ? 'border border-accent bg-accent text-ink' : 'border border-line-strong bg-bg text-fg hover:border-accent'
  }`
}

const inputCls =
  'h-10 rounded-lg border border-line-strong bg-bg px-2.5 text-sm text-fg outline-none focus:border-accent'

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2.5 pt-4">
      <span className="eyebrow">{label}</span>
      {children}
    </div>
  )
}

export default function App() {
  const [dark, toggleDark] = useDarkMode()
  const [jobs, setJobs] = useState<Job[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const { job: polledJob } = useJob(activeId)
  const [view, setView] = useState<'create' | 'editor'>('create')
  const [editIndex, setEditIndex] = useState(1)
  // Klip yang sudah diedit menimpa data polling (URL baru + ?v= agar video dimuat ulang).
  const [edited, setEdited] = useState<Record<string, ClipResult>>({})
  const job = polledJob
    ? { ...polledJob, clips: polledJob.clips.map((c) => edited[`${polledJob.job_id}:${c.index}`] ?? c) }
    : null

  const [source, setSource] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [count, setCount] = useState(5)
  const [noCaptions, setNoCaptions] = useState(false)
  const [presets, setPresets] = useState<SubtitlePreset[]>([])
  const [presetId, setPresetId] = useState<string | null>(null)
  const [subtitle, setSubtitle] = useState<SubtitleStyleParams>(DEFAULT_SUBTITLE)
  const [watermark, setWatermark] = useState<WatermarkParams>(DEFAULT_WATERMARK)
  const [hook, setHook] = useState<HookParams>({ enabled: false, duration: 5 })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const refreshJobs = useCallback(() => {
    listJobs().then(setJobs)
  }, [])

  useEffect(() => {
    refreshJobs()
    getSubtitlePresets().then((p) => {
      setPresets(p)
      if (p[0]) applyPreset(p[0])
    })
  }, [refreshJobs])

  // Segarkan riwayat saat status job aktif berubah (mis. selesai).
  useEffect(() => {
    if (job) refreshJobs()
  }, [job?.state, refreshJobs]) // eslint-disable-line react-hooks/exhaustive-deps

  function applyPreset(p: SubtitlePreset) {
    setPresetId(p.id)
    setSubtitle({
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

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!source.trim() && !file) {
      setError('Tempel link video atau unggah file terlebih dahulu.')
      return
    }
    setError(null)
    setSubmitting(true)
    try {
      const res = await createJob({
        source,
        file: file ?? undefined,
        count,
        noCaptions,
        watermark,
        subtitleStyle: subtitle,
        hook,
      })
      if ('error' in res) {
        setError(res.error)
      } else {
        setActiveId(res.job_id)
        setSource('')
        setFile(null)
        refreshJobs()
      }
    } catch {
      setError('Gagal menghubungi server.')
    } finally {
      setSubmitting(false)
    }
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault()
    const f = e.dataTransfer.files?.[0]
    if (f) setFile(f)
  }

  return (
    <div
      className="flex min-h-full flex-col md:h-full md:flex-row"
      onDragOver={(e) => e.preventDefault()}
      onDrop={activeId ? undefined : onDrop}
    >
      <HistorySidebar
        jobs={jobs}
        activeId={activeId}
        view={view}
        onView={setView}
        onSelect={(id) => {
          setActiveId(id)
          setEditIndex(1)
        }}
        onNew={() => {
          setActiveId(null)
          setView('create')
        }}
        onChanged={refreshJobs}
      />

      <main className="flex min-w-0 flex-1 flex-col gap-10 overflow-y-auto px-4 pt-8 pb-16 md:px-12">
        <Header dark={dark} toggleDark={toggleDark} />

        {view === 'editor' ? (
          <EditorTab
            job={job}
            doneJobs={jobs.filter((j) => j.state === 'done')}
            index={editIndex}
            onSelectJob={(id) => {
              setActiveId(id)
              setEditIndex(1)
            }}
            onSelectIndex={setEditIndex}
            onSaved={(jobId, c) => setEdited((m) => ({ ...m, [`${jobId}:${c.index}`]: c }))}
          />
        ) : activeId ? (
          <>
            {job ? (
              <ProgressPanel job={job} />
            ) : (
              <div className="flex items-center gap-2 text-sm text-muted">
                <Loader2 size={16} className="animate-spin" /> Memuat…
              </div>
            )}
            {job && (
              <ClipGallery
                clips={job.clips}
                onEdit={(i) => {
                  setEditIndex(i)
                  setView('editor')
                }}
              />
            )}
          </>
        ) : (
          <form
            onSubmit={submit}
            className="flex flex-col gap-6 rounded-[20px] border border-line bg-surface p-6 md:p-10"
          >
            <div className="flex flex-col gap-2">
              <h1 className="font-display text-3xl leading-tight font-bold tracking-tight md:text-[40px]">
                Ubah satu video panjang jadi <span className="text-accent-ink">klip vertikal siap upload</span>.
              </h1>
              <p className="max-w-160 text-base leading-normal text-muted">
                ClipStash mencari momen terbaik lewat heatmap &amp; deteksi audio, memotongnya ke format vertikal, dan
                menambahkan caption offline.
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <label className="flex h-14 min-w-0 flex-[1_1_420px] items-center gap-3 rounded-xl border border-line-strong bg-bg px-4.5 focus-within:border-accent">
                <Link2 size={20} className="shrink-0 text-accent-ink" />
                <span className="sr-only">Link video</span>
                <input
                  type="text"
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  placeholder="Tempel link YouTube atau video lainnya…"
                  className="min-w-0 flex-1 bg-transparent text-[15px] text-fg outline-none"
                />
              </label>
              <button
                type="submit"
                disabled={submitting}
                className="flex h-14 items-center gap-2 rounded-xl bg-accent px-7 text-[15px] font-bold text-ink hover:bg-accent-hover disabled:opacity-60"
              >
                {submitting ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={18} />}
                Buat klip
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
              <span>atau</span>
              <input
                ref={fileInput}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              {file ? (
                <span className="flex h-11 items-center gap-2 rounded-[10px] border border-accent px-4 text-fg">
                  <Upload size={16} /> {file.name}
                  <button type="button" onClick={() => setFile(null)} aria-label="Hapus file" className="text-muted hover:text-fg">
                    <X size={16} />
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  className="flex h-11 items-center gap-2 rounded-[10px] border border-dashed border-line-strong px-4 text-fg hover:border-accent"
                >
                  <Upload size={16} /> Unggah file video
                </button>
              )}
              <span>· seret &amp; lepas di mana saja</span>
            </div>

            {error && <p className="text-sm text-red-400">{error}</p>}

            <div className="grid grid-cols-1 gap-4 border-t border-line pt-2 sm:grid-cols-2 xl:grid-cols-4">
              <Field label="Jumlah klip">
                <div className="flex flex-wrap gap-1.5">
                  {[3, 5, 8, 10].map((n) => (
                    <button key={n} type="button" onClick={() => setCount(n)} aria-pressed={count === n} className={pill(count === n)}>
                      {n}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Posisi subtitle">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['top', 'Atas'],
                      ['middle', 'Tengah'],
                      ['bottom', 'Bawah'],
                    ] as [SubtitlePosition, string][]
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      disabled={noCaptions}
                      onClick={() => setSubtitle({ ...subtitle, position: k })}
                      aria-pressed={subtitle.position === k}
                      className={`${pill(subtitle.position === k)} disabled:opacity-40`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Ukuran subtitle">
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={32}
                    max={96}
                    value={subtitle.size}
                    disabled={noCaptions}
                    onChange={(e) => setSubtitle({ ...subtitle, size: Number(e.target.value) })}
                    className="flex-1 accent-accent"
                    aria-label="Ukuran subtitle"
                  />
                  <span className="w-8 text-sm tabular-nums text-muted">{subtitle.size}</span>
                </div>
              </Field>
              <Field label="Opsi">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={!noCaptions}
                    onChange={(e) => setNoCaptions(!e.target.checked)}
                    className="size-4 accent-accent"
                  />
                  Caption otomatis
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={hook.enabled}
                    onChange={(e) => setHook({ ...hook, enabled: e.target.checked })}
                    className="size-4 accent-accent"
                  />
                  Hook pembuka
                  {hook.enabled && (
                    <input
                      type="number"
                      min={1}
                      max={15}
                      step={0.5}
                      value={hook.duration}
                      onChange={(e) => setHook({ ...hook, duration: Number(e.target.value) })}
                      className={`${inputCls} h-8 w-16`}
                      aria-label="Durasi hook (detik)"
                    />
                  )}
                </label>
              </Field>
            </div>

            {!noCaptions && presets.length > 0 && (
              <div className="flex flex-col gap-3">
                <span className="eyebrow">Template caption</span>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  {presets.map((p) => {
                    const on = presetId === p.id
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applyPreset(p)}
                        aria-pressed={on}
                        className={`flex h-26 flex-col items-center justify-center gap-2.5 rounded-xl bg-bg ${
                          on ? 'border-2 border-accent' : 'border border-line-strong hover:border-accent'
                        }`}
                      >
                        <span
                          className="rounded-md px-2 py-0.5 text-xl"
                          style={{
                            fontFamily: p.style.font,
                            fontWeight: p.style.bold ? 700 : 500,
                            color: p.style.color,
                            background: p.style.box ? p.style.box_color : undefined,
                            textShadow: p.style.box ? undefined : `0 2px 0 ${p.style.outline_color}`,
                          }}
                        >
                          Aa
                        </span>
                        <span className="text-xs font-medium text-muted">{p.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-col gap-3 border-t border-line pt-6">
              <span className="eyebrow">Watermark</span>
              <div className="flex flex-wrap items-start gap-6">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['none', 'Tanpa'],
                      ['text', 'Teks'],
                      ['image', 'Gambar'],
                    ] as [WatermarkParams['type'], string][]
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setWatermark({ ...watermark, type: k })}
                      aria-pressed={watermark.type === k}
                      className={pill(watermark.type === k)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {watermark.type !== 'none' && (
                  <>
                    <div className="flex min-w-60 flex-1 flex-col gap-3">
                      {watermark.type === 'text' ? (
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={watermark.text}
                            onChange={(e) => setWatermark({ ...watermark, text: e.target.value })}
                            placeholder="@akunmu"
                            className={`${inputCls} flex-1`}
                            aria-label="Teks watermark"
                          />
                          <input
                            type="color"
                            value={watermark.color}
                            onChange={(e) => setWatermark({ ...watermark, color: e.target.value })}
                            className="h-10 w-12 cursor-pointer rounded-lg border border-line-strong bg-bg p-1"
                            aria-label="Warna watermark"
                          />
                        </div>
                      ) : (
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => setWatermark({ ...watermark, image: e.target.files?.[0] ?? null })}
                          className="text-sm text-muted file:mr-3 file:h-10 file:rounded-lg file:border-0 file:bg-raised file:px-3 file:font-semibold file:text-fg"
                          aria-label="Gambar watermark"
                        />
                      )}
                      <label className="flex items-center gap-3 text-sm text-muted">
                        Opasitas
                        <input
                          type="range"
                          min={0.1}
                          max={1}
                          step={0.05}
                          value={watermark.opacity}
                          onChange={(e) => setWatermark({ ...watermark, opacity: Number(e.target.value) })}
                          className="flex-1 accent-accent"
                        />
                        <span className="w-10 tabular-nums">{Math.round(watermark.opacity * 100)}%</span>
                      </label>
                      <label className="flex items-center gap-3 text-sm text-muted">
                        Skala
                        <input
                          type="range"
                          min={0.05}
                          max={0.6}
                          step={0.01}
                          value={watermark.scale}
                          onChange={(e) => setWatermark({ ...watermark, scale: Number(e.target.value) })}
                          className="flex-1 accent-accent"
                        />
                        <span className="w-10 tabular-nums">{Math.round(watermark.scale * 100)}%</span>
                      </label>
                    </div>
                    <div className="flex flex-col items-center gap-2">
                      <PositionPicker
                        value={watermark.position}
                        onChange={(position) => setWatermark({ ...watermark, position })}
                      />
                      <span className="text-xs text-muted">Posisi</span>
                    </div>
                  </>
                )}
              </div>
            </div>
          </form>
        )}
      </main>
    </div>
  )
}
