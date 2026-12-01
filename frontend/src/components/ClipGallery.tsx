import { Check, Copy, Download, FileText, FolderDown, Pencil } from 'lucide-react'
import { useState } from 'react'
import type { ClipResult } from '../lib/api'
import { ClipEditor } from './ClipEditor'

function fmtTime(s: number) {
  const m = Math.floor(s / 60)
  const sec = Math.round(s % 60)
  return `${m}:${sec.toString().padStart(2, '0')}`
}

function triggerDownload(url: string, filename: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
}

function downloadAllMp4(clips: ClipResult[]) {
  // Stagger tiap unduhan supaya browser tidak memblokir sebagai "multiple downloads".
  clips.forEach((c, i) => {
    setTimeout(() => triggerDownload(c.url, c.file), i * 400)
  })
}

function CopyTextButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  if (!text) return null
  return (
    <button
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      }}
      className="flex h-10 w-11 items-center justify-center rounded-lg bg-raised hover:text-accent-ink"
      title={copied ? 'Disalin' : 'Salin teks'}
      aria-label="Salin teks"
    >
      {copied ? <Check size={16} /> : <Copy size={16} />}
    </button>
  )
}

export function ClipGallery({ jobId, clips: initial }: { jobId: string; clips: ClipResult[] }) {
  // Klip yang sudah diedit menimpa data dari polling (URL baru + ?v= agar video dimuat ulang).
  const [edited, setEdited] = useState<Record<number, ClipResult>>({})
  const [editing, setEditing] = useState<number | null>(null)
  const clips = initial.map((c) => edited[c.index] ?? c)
  if (clips.length === 0) return null
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-display text-[22px] font-semibold">{clips.length} klip siap upload</h2>
        <button
          onClick={() => downloadAllMp4(clips)}
          className="flex h-11 items-center gap-2 rounded-[10px] bg-accent px-4 text-sm font-bold text-ink hover:bg-accent-hover"
        >
          <FolderDown size={16} /> Unduh semua (.mp4)
        </button>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-6">
        {clips.map((c, i) => (
          <article key={c.file} className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-2.5">
            <div className="relative overflow-hidden rounded-[10px] bg-black">
              <video src={c.url} controls preload="metadata" className="aspect-9/16 w-full object-cover" />
              <span className="pointer-events-none absolute top-2.5 left-2.5 rounded-lg bg-accent px-2 py-1 text-[13px] font-bold text-ink">
                #{i + 1} · {c.score.toFixed(1)}
              </span>
            </div>
            <div className="flex flex-col gap-1.5 px-1">
              {c.text && (
                <h3 className="line-clamp-2 text-[15px] leading-snug font-semibold" title={c.text}>
                  {c.text}
                </h3>
              )}
              <span className="text-xs text-muted">
                {fmtTime(c.start)}–{fmtTime(c.end)} · durasi {fmtTime(c.end - c.start)}
              </span>
            </div>
            <div className="flex gap-2 px-1 pb-1">
              <button
                onClick={() => setEditing(c.index)}
                className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-raised text-[13px] font-semibold hover:text-accent-ink"
              >
                <Pencil size={14} /> Edit
              </button>
              <CopyTextButton text={c.text} />
              {c.srt_url && (
                <a
                  href={c.srt_url}
                  download
                  aria-label="Unduh subtitle .srt"
                  title="Unduh .srt"
                  className="flex h-10 w-11 items-center justify-center rounded-lg bg-raised hover:text-accent-ink"
                >
                  <FileText size={16} />
                </a>
              )}
              <a
                href={c.url}
                download
                aria-label="Unduh klip MP4"
                title="Unduh MP4"
                className="flex h-10 w-11 items-center justify-center rounded-lg bg-accent text-ink hover:bg-accent-hover"
              >
                <Download size={16} />
              </a>
            </div>
          </article>
        ))}
      </div>
      {editing !== null && (
        <ClipEditor
          jobId={jobId}
          clip={clips.find((c) => c.index === editing)!}
          onClose={() => setEditing(null)}
          onSaved={(c) => setEdited((m) => ({ ...m, [c.index]: c }))}
        />
      )}
    </section>
  )
}
