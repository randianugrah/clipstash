import type { WatermarkPosition } from '../lib/api'

const POINTS: { key: WatermarkPosition; className: string }[] = [
  { key: 'top-left', className: 'top-1.5 left-1.5' },
  { key: 'top-right', className: 'top-1.5 right-1.5' },
  { key: 'center', className: 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2' },
  { key: 'bottom-left', className: 'bottom-1.5 left-1.5' },
  { key: 'bottom-right', className: 'bottom-1.5 right-1.5' },
]

export function PositionPicker({
  value,
  onChange,
}: {
  value: WatermarkPosition
  onChange: (p: WatermarkPosition) => void
}) {
  return (
    <div className="relative h-24 w-14 shrink-0 rounded-lg border border-line-strong bg-bg">
      {POINTS.map((p) => (
        <button
          key={p.key}
          type="button"
          onClick={() => onChange(p.key)}
          className={`absolute size-3.5 rounded-full border-2 transition-colors ${p.className} ${
            value === p.key ? 'border-accent bg-accent' : 'border-line-strong bg-raised hover:border-accent'
          }`}
          aria-label={p.key}
          aria-pressed={value === p.key}
        />
      ))}
    </div>
  )
}
