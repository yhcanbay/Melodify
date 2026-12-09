import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import type { MobileTrack } from '../../../src/shared/mobile'
import { MobileIcon } from './MobileIcon'
import { TrackArtwork } from './TrackArtwork'
import { trackSubtitle } from './trackSubtitle'

export function TrackRow({ track, current, accessible = true, disabled, onPlay, index, total, height, action, options, ...rowProps }: ComponentPropsWithoutRef<'li'> & {
  track: MobileTrack
  current: boolean
  accessible?: boolean
  disabled: boolean
  onPlay: () => void
  index: number
  total: number
  height: number
  action?: ReactNode
  options?: ReactNode
}) {
  const subtitle = trackSubtitle(track)
  return (
    <li {...rowProps} data-track-id={track.id} data-track-index={index} data-current={current || undefined}
      aria-setsize={total} aria-posinset={index + 1} className="mobile-track-row" style={{ height }}>
      <button type="button" className="mobile-track-button" aria-current={current || undefined}
        disabled={disabled || !accessible || track.access !== 'available'} onClick={onPlay}>
        <TrackArtwork className="mobile-track-cover" track={track} accessible={accessible} />
        <span className="mobile-track-info">
          <strong>{track.title}</strong>
          {subtitle && <small>{subtitle}</small>}
        </span>
        {track.access === 'available' && <span className="mobile-sr-only">Çal</span>}
        {action === undefined && <MobileIcon name="play" />}
      </button>
      {action}
      {options}
    </li>
  )
}
