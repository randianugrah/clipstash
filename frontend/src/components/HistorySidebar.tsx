import { CheckCircle2, Clock, Loader2, Plus, Scissors, SlidersHorizontal, Sparkles, Trash2, XCircle } from 'lucide-react'
import { clearFinished, deleteJob } from '../lib/api'
import type { Job } from '../lib/api'

function timeAgo(ts: number) {
  const s = Math.floor(Date.now() / 1000 - ts)
  if (s < 60) return 'baru saja'
  if (s < 3600) return `${Math.floor(s / 60)}m lalu`
  if (s < 86400) return `${Math.floor(s / 3600)}j lalu`
  return `${Math.floor(s / 86400)}h lalu`
}

export function HistorySidebar({
  jobs,
  activeId,
  view,
  onView,
  onSelect,
  onNew,
  onChanged,
}: {
  jobs: Job[]
  activeId: string | null
  view: 'create' | 'editor'
  onView: (v: 'create' | 'editor') => void
  onSelect: (id: string) => void
  onNew: () => void
  onChanged: () => void
}) {
  const hasFinished = jobs.some((j) => j.state !== 'running')

  async function handleDelete(e: React.MouseEvent, id: string) {
    e.stopPropagation()
    if (await deleteJob(id)) {
      if (activeId === id) onNew()
      onChanged()
    }
  }

  return (
    <nav
      aria-label="Navigasi utama"
      className="flex shrink-0 flex-col gap-7 border-b border-line bg-panel px-4 py-6 md:h-full md:w-64 md:border-r md:border-b-0"
    >
      <div className="flex items-center gap-2.5 px-2">
        <div className="flex size-8 items-center justify-center rounded-[9px] bg-accent text-ink">
          <Scissors size={18} strokeWidth={2.4} />
        </div>
        <span className="font-display text-xl font-bold tracking-tight">ClipStash</span>
      </div>

      <button
        onClick={onNew}
        className="flex h-11 items-center justify-center gap-2 rounded-[10px] bg-accent text-sm font-semibold text-ink hover:bg-accent-hover"
      >
        <Plus size={16} strokeWidth={2.4} /> Klip baru
      </button>

      <div className="flex flex-col gap-0.5" role="tablist" aria-label="Menu">
        {(
          [
            ['create', 'Buat klip', Scissors],
            ['editor', 'Editor', SlidersHorizontal],
          ] as const
        ).map(([k, label, Icon]) => (
          <button
            key={k}
            role="tab"
            aria-selected={view === k}
            onClick={() => onView(k)}
            className={`flex h-10 items-center gap-2.5 rounded-[10px] px-3 text-sm font-medium transition-colors ${
              view === k ? 'bg-raised text-fg' : 'text-muted hover:bg-raised/60 hover:text-fg'
            }`}
          >
            <Icon size={16} /> {label}
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <span className="eyebrow px-3">Riwayat</span>
        {jobs.length === 0 && <p className="px-3 py-2 text-xs text-muted">Belum ada riwayat di sesi ini.</p>}
        <div className="flex max-h-64 flex-col gap-0.5 overflow-y-auto md:max-h-none md:flex-1">
          {jobs.map((j) => (
            <div
              key={j.job_id}
              onClick={() => onSelect(j.job_id)}
              aria-current={activeId === j.job_id ? 'page' : undefined}
              className={`group flex cursor-pointer flex-col gap-0.5 rounded-[10px] px-3 py-2.5 text-left text-sm transition-colors ${
                activeId === j.job_id ? 'bg-raised text-fg' : 'text-muted hover:bg-raised/60 hover:text-fg'
              }`}
            >
              <span className="flex items-center gap-2">
                {j.state === 'running' && <Loader2 size={14} className="shrink-0 animate-spin text-accent-ink" />}
                {j.state === 'done' && <CheckCircle2 size={14} className="shrink-0 text-accent-ink" />}
                {(j.state === 'error' || j.state === 'cancelled') && (
                  <XCircle size={14} className="shrink-0 text-red-400" />
                )}
                <span className="truncate font-medium">{j.title ?? j.source}</span>
                {j.state !== 'running' && (
                  <button
                    onClick={(e) => handleDelete(e, j.job_id)}
                    className="ml-auto hidden shrink-0 text-muted hover:text-red-400 group-hover:block"
                    title="Hapus"
                    aria-label="Hapus"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </span>
              <span className="flex items-center gap-1 pl-[22px] text-xs text-muted">
                <Clock size={10} /> {timeAgo(j.created_at)}
                {j.state === 'done' && ` · ${j.clips.length} klip`}
              </span>
            </div>
          ))}
        </div>
      </div>

      {hasFinished && (
        <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
          <span className="text-xs text-muted">Hapus file hasil yang sudah selesai untuk menghemat disk.</span>
          <button
            onClick={async () => {
              await clearFinished()
              onChanged()
              onNew()
            }}
            className="flex items-center gap-1.5 text-left text-sm font-semibold text-accent-ink hover:underline"
          >
            <Sparkles size={14} /> Bersihkan hasil selesai
          </button>
        </div>
      )}
    </nav>
  )
}
