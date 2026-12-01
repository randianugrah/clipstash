import {
  Brain,
  CheckCircle2,
  Clock,
  Download,
  Film,
  type LucideIcon,
  Search,
  Square,
  XCircle,
} from 'lucide-react'
import { cancelJob, type Job } from '../lib/api'

const STAGE_META: Record<string, { label: string; icon: LucideIcon }> = {
  queued: { label: 'Menunggu...', icon: Clock },
  fetching: { label: 'Mengambil video', icon: Download },
  fetched: { label: 'Video didapat', icon: Download },
  picking: { label: 'Memilih momen', icon: Search },
  picked: { label: 'Momen dipilih', icon: Search },
  model: { label: 'Memuat model Whisper', icon: Brain },
  rendering: { label: 'Merender klip', icon: Film },
  done: { label: 'Selesai', icon: CheckCircle2 },
}

export function ProgressPanel({ job }: { job: Job }) {
  const meta = STAGE_META[job.stage] ?? { label: job.stage, icon: Clock }
  const isError = job.state === 'error'
  const isCancelled = job.state === 'cancelled'
  const isDone = job.state === 'done'
  const failed = isError || isCancelled
  const Icon = isError ? XCircle : isCancelled ? Square : meta.icon

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center gap-4">
        <div
          className={`flex size-12 shrink-0 items-center justify-center rounded-[10px] ${
            failed ? 'bg-red-500/15 text-red-400' : 'bg-accent text-ink'
          }`}
        >
          <Icon size={20} className={job.state === 'running' ? 'animate-pulse' : ''} />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-2xl font-bold tracking-tight">{job.title ?? job.source}</h1>
          <div className="flex flex-wrap gap-4 text-sm">
            <span className={failed ? 'text-red-400' : 'text-muted'}>{failed ? job.error : meta.label}</span>
            {isDone && <span className="font-semibold text-accent-ink">{job.clips.length} klip ditemukan</span>}
          </div>
        </div>
        {!failed && !isDone && <span className="text-sm font-semibold tabular-nums text-muted">{job.progress}%</span>}
        {job.state === 'running' && (
          <button
            onClick={() => cancelJob(job.job_id)}
            className="flex h-11 items-center gap-1.5 rounded-[10px] border border-line-strong bg-raised px-4 text-sm font-semibold hover:border-red-400 hover:text-red-400"
          >
            <Square size={14} /> Batalkan
          </button>
        )}
      </div>

      {!failed && !isDone && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-raised">
          <div className="h-full rounded-full bg-accent transition-all duration-500" style={{ width: `${job.progress}%` }} />
        </div>
      )}

      {!isDone && (
        <ul className="flex max-h-32 flex-col gap-1 overflow-y-auto text-xs text-muted">
          {job.log
            .slice()
            .reverse()
            .map((e, i) => (
              <li key={i}>{e.message}</li>
            ))}
        </ul>
      )}
    </section>
  )
}
