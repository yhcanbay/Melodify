import { useState } from 'react'
import type { CSSProperties } from 'react'

export function RangeControl({ label, value, min = 0, max, step = 1, disabled, valueText, onCommit }: {
  label: string
  value: number
  min?: number
  max: number
  step?: number
  disabled?: boolean
  valueText?: (value: number) => string
  onCommit: (value: number) => Promise<void>
}) {
  const [draft, setDraft] = useState<number | null>(null)
  const [committing, setCommitting] = useState(false)
  const displayed = Math.min(max, Math.max(min, draft ?? value))

  async function commit(next: number) {
    if (draft === null || committing) return
    setCommitting(true)
    try { await onCommit(next) }
    finally { setDraft(null); setCommitting(false) }
  }

  return <input className="mobile-range-control" aria-label={label} aria-valuetext={valueText?.(displayed)}
    type="range" min={min} max={max} step={step} value={displayed}
    style={{ '--range-fill': `${100 * (displayed - min) / (max - min)}%` } as CSSProperties}
    disabled={disabled || committing}
    onPointerDown={(event) => setDraft(Number(event.currentTarget.value))}
    onChange={(event) => setDraft(Number(event.target.value))}
    onPointerUp={(event) => { void commit(Number(event.currentTarget.value)) }}
    onKeyUp={(event) => { void commit(Number(event.currentTarget.value)) }}
    onBlur={(event) => { void commit(Number(event.currentTarget.value)) }}
    onPointerCancel={() => setDraft(null)} />
}
