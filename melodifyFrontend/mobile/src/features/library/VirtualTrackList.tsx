import { useEffect } from 'react'
import type { KeyboardEvent } from 'react'
import type { MobileTrack } from '../../../../src/shared/mobile'
import { MobileIcon } from '../../components/MobileIcon'
import { useTrackViewport } from '../../components/useTrackViewport'
import { TrackRow } from '../../components/TrackRow'

export function VirtualTrackList({ tracks, currentTrackId, accessible, disabled, onPlay, onTrackOptions, resetKey }: {
  tracks: MobileTrack[]
  currentTrackId: string | null
  accessible: boolean
  disabled: boolean
  onPlay: (id: string) => void
  onTrackOptions?: (track: MobileTrack) => void
  resetKey: string
}) {
  const { viewport, fontProbe, start, end, rowHeight, syncScroll, reveal } = useTrackViewport(tracks.length, 58)

  useEffect(() => {
    if (viewport.current) viewport.current.scrollTop = 0
  }, [resetKey, viewport])

  function navigate(event: KeyboardEvent) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-track-index]')
    const current = Number(row?.dataset.trackIndex ?? 0)
    const next = Math.max(0, Math.min(tracks.length - 1, event.key === 'Home' ? 0 : event.key === 'End' ? tracks.length - 1 : current + (event.key === 'ArrowDown' ? 1 : -1)))
    if (tracks.length === 0) return
    event.preventDefault()
    const element = reveal(next)
    requestAnimationFrame(() => element?.querySelector<HTMLButtonElement>(`[data-track-index="${next}"] button`)?.focus({ preventScroll: true }))
  }

  return (
    <div ref={viewport} className="mobile-library-viewport" tabIndex={0} role="region" aria-label="Kaydırılabilir kitaplık" onScroll={syncScroll} onKeyDown={navigate}>
      <span ref={fontProbe} className="mobile-font-probe" aria-hidden="true">M</span>
      <ul className="mobile-track-list" aria-label="Kitaplık parçaları">
        {start > 0 && <li role="presentation" aria-hidden="true" style={{ height: start * rowHeight }} />}
        {tracks.slice(start, end).map((track, offset) => (
          <TrackRow key={track.id} track={track} current={track.id === currentTrackId} accessible={accessible} disabled={disabled} onPlay={() => onPlay(track.id)} index={start + offset} total={tracks.length} height={rowHeight}
            options={onTrackOptions && (
              <button type="button" className="mobile-icon-button mobile-track-options" aria-label={`${track.title} seçenekleri`} aria-haspopup="dialog"
                disabled={disabled || !accessible || track.access !== 'available'} onClick={() => onTrackOptions(track)}>
                <MobileIcon name="more" />
              </button>
            )} />
        ))}
        {end < tracks.length && <li role="presentation" aria-hidden="true" style={{ height: (tracks.length - end) * rowHeight }} />}
      </ul>
    </div>
  )
}
