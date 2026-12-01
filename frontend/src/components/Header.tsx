import { Moon, Sun } from 'lucide-react'

export function Header({ dark, toggleDark }: { dark: boolean; toggleDark: () => void }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <p className="text-sm text-muted">Tanpa AI · heatmap &amp; deteksi audio · caption offline</p>
      <button
        onClick={toggleDark}
        className="flex size-11 items-center justify-center rounded-[10px] border border-line bg-surface text-fg hover:bg-raised"
        aria-label="Toggle dark mode"
      >
        {dark ? <Sun size={18} /> : <Moon size={18} />}
      </button>
    </header>
  )
}
