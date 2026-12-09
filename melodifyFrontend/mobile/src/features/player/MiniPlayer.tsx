import type { MobilePlaybackSnapshot } from '../../../../src/shared/mobile'
import { MobileIcon } from '../../components/MobileIcon'
import { usePlaybackCommand } from './usePlaybackCommand'
import { TrackArtwork } from '../../components/TrackArtwork'
import { trackSubtitle } from '../../components/trackSubtitle'

export function MiniPlayer({ snapshot, onOpen }: { snapshot: MobilePlaybackSnapshot; onOpen: () => void }) {
  const { dispatch, pending, error } = usePlaybackCommand()
  const track = snapshot.queue.find((item) => item.id === snapshot.currentTrackId)
  if (!track) return null
  const subtitle = trackSubtitle(track)
  return (
    <div className="mobile-mini-bar">
      <button
      className="mobile-mini-player"
      type="button"
      onClick={onOpen}
      aria-label={`${track.title}, oynatıcıyı aç`}
    >
      <TrackArtwork className="mobile-mini-art" track={track} />
      <span>
        <strong>{track.title}</strong>
        {subtitle && <small>{subtitle}</small>}
      </span>
      </button>
      <button type="button" className="mobile-icon-button mobile-mini-toggle" aria-label={snapshot.isPlaying ? 'Mini oynatıcıdan duraklat' : 'Mini oynatıcıdan oynat'} disabled={pending || snapshot.restoring} onClick={() => { void dispatch({ type: snapshot.isPlaying ? 'pause' : 'play' }) }}><MobileIcon name={snapshot.isPlaying ? 'pause' : 'play'} /></button>
      {(error || snapshot.error) && <span className="mobile-mini-error" role="alert">{error ?? snapshot.error}</span>}
    </div>
  )
}
