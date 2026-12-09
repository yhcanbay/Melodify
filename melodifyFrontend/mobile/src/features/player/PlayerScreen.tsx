import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import type { MobileFolder, MobilePlaybackSnapshot, MobilePlaylistsSnapshot } from '../../../../src/shared/mobile'
import { FeaturePlaceholder } from '../../components/FeaturePlaceholder'
import { MobileDialog } from '../../components/MobileDialog'
import { MobileIcon } from '../../components/MobileIcon'
import { mobilePlatform } from '../../platform'
import { describePlatformError } from '../../platform/errors'
import { playlistContains } from '../playlists/playlistTracks'
import { usePlaybackCommand } from './usePlaybackCommand'
import { TrackArtwork } from '../../components/TrackArtwork'
import { trackSubtitle } from '../../components/trackSubtitle'
import { RangeControl } from '../../components/RangeControl'

function time(value: number) {
  const seconds = Math.floor(value / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

const repeatLabels = { off: 'Tekrar kapalı', once: 'Her parça iki kez', one: 'Aynı parça sürekli' } as const
const nextRepeat = { off: 'one', one: 'once', once: 'off' } as const
const percent = (value: number) => `%${Math.round(value * 100)}`

export function PlayerScreen({ snapshot, playlists, folder, onOpenQueue }: {
  snapshot: MobilePlaybackSnapshot; playlists: MobilePlaylistsSnapshot; folder: MobileFolder | null; onOpenQueue: () => void
}) {
  const { dispatch, pending, error } = usePlaybackCommand()
  const track = snapshot.queue.find((item) => item.id === snapshot.currentTrackId)
  const subtitle = track ? trackSubtitle(track) : ''
  const disabled = pending || snapshot.restoring || !track
  const canSkip = !disabled && snapshot.queue.length > 1
  const swipe = useRef<{ pointerId: number; x: number; y: number; trackId: string; axis?: 'x' | 'y' } | null>(null)
  const [volumeOpen, setVolumeOpen] = useState(false)
  const [favoriteBusy, setFavoriteBusy] = useState(false)
  const [favoriteError, setFavoriteError] = useState('')
  const favorites = playlists.playlists.find((playlist) => playlist.name.trim().toLocaleLowerCase('tr') === 'beğendiklerim')
  const liked = !!(track && favorites && playlistContains(favorites, track))
  const [sample, setSample] = useState<{ snapshot: MobilePlaybackSnapshot; positionMs: number } | null>(null)
  const positionMs = sample?.snapshot === snapshot ? sample.positionMs : snapshot.positionMs
  const durationMs = snapshot.durationMs || track?.durationMs || 0

  function startSwipe(event: PointerEvent<HTMLDivElement>) {
    if (!canSkip || !track || !event.isPrimary || event.button !== 0 || (event.target as HTMLElement).closest('button')) return
    swipe.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, trackId: track.id }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function moveSwipe(event: PointerEvent<HTMLDivElement>) {
    const gesture = swipe.current
    if (!gesture || event.pointerId !== gesture.pointerId) return
    const dx = event.clientX - gesture.x
    const dy = event.clientY - gesture.y
    if (!gesture.axis && Math.max(Math.abs(dx), Math.abs(dy)) > 10) {
      gesture.axis = Math.abs(dx) > Math.abs(dy) * 1.25 ? 'x' : 'y'
    }
    if (gesture.axis !== 'x') return
    event.currentTarget.dataset.swiping = ''
    event.currentTarget.style.setProperty('--player-swipe', `${Math.max(-48, Math.min(48, dx * 0.24))}px`)
  }

  function finishSwipe(event: PointerEvent<HTMLDivElement>) {
    const gesture = swipe.current
    if (!gesture || event.pointerId !== gesture.pointerId) return
    swipe.current = null
    delete event.currentTarget.dataset.swiping
    event.currentTarget.style.removeProperty('--player-swipe')
    if (event.type !== 'pointerup' || !canSkip || gesture.trackId !== track?.id || gesture.axis === 'y') return
    const dx = event.clientX - gesture.x
    const dy = event.clientY - gesture.y
    if (Math.abs(dx) >= 52 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      void dispatch({ type: dx < 0 ? 'next' : 'previousTrack' })
    }
  }

  async function toggleFavorite() {
    if (!track || !folder || favoriteBusy) return
    setFavoriteBusy(true)
    setFavoriteError('')
    try { await mobilePlatform.playlists.dispatch({ type: 'toggleFavorite', trackId: track.id, libraryId: folder.id }) }
    catch (cause) { setFavoriteError(describePlatformError(cause)) }
    finally { setFavoriteBusy(false) }
  }

  useEffect(() => {
    if (mobilePlatform.kind !== 'android' || !snapshot.isPlaying) return
    let active = true
    let timer: number | undefined

    async function readPosition() {
      try {
        if (document.visibilityState === 'visible') {
          const position = await mobilePlatform.playback.getPosition()
          if (active && position.currentTrackId === snapshot.currentTrackId) {
            setSample({ snapshot, positionMs: position.positionMs })
          }
        }
      } catch {
        // The regular playback snapshot supplies a position if sampling fails.
      } finally {
        if (active) timer = window.setTimeout(readPosition, 500)
      }
    }

    void readPosition()
    return () => { active = false; window.clearTimeout(timer) }
  }, [snapshot])

  return (
    <>
      {!track ? <FeaturePlaceholder icon="music" title="Bir parça seç" description="Kitaplıktan dinlemek istediğin parçayı seç." availability={snapshot.availability} /> : (
        <div className="mobile-player-controls">
          <div className="mobile-player-track" onPointerDown={startSwipe} onPointerMove={moveSwipe}
            onPointerUp={finishSwipe} onPointerCancel={finishSwipe} onLostPointerCapture={finishSwipe}>
            <div className="mobile-player-cover"><TrackArtwork key={track.id} className="mobile-player-art" track={track} /></div>
            <div className="mobile-player-details">
              <div className="mobile-player-meta">
                <h2 title={track.title}>{track.title}</h2>
                {subtitle && <p>{subtitle}</p>}
              </div>
              {playlists.availability.state === 'available' && track.libraryId === folder?.id && (
                <button type="button" className="mobile-icon-button mobile-player-favorite" aria-label="Beğendiklerim" aria-pressed={liked}
                  disabled={disabled || favoriteBusy || folder.access !== 'granted'} onClick={() => { void toggleFavorite() }}>
                  <MobileIcon name="heart" />
                </button>
              )}
            </div>
          </div>
          <div className="mobile-player-deck">
            <div className="mobile-player-timeline">
              <RangeControl key={track.id} label="Parça konumu" value={durationMs ? positionMs : 0} valueText={time} max={durationMs || 1}
                disabled={disabled || !durationMs} onCommit={(positionMs) => dispatch({ type: 'seek', positionMs })} />
              <div><span>{time(positionMs)}</span><span>{durationMs ? time(durationMs) : '—'}</span></div>
            </div>
            <div className="mobile-playback-buttons">
              <button type="button" className="mobile-icon-button" aria-label="Önceki" disabled={!canSkip} onClick={() => { void dispatch({ type: 'previousTrack' }) }}><MobileIcon name="previous" /></button>
              <button type="button" className="mobile-icon-button mobile-primary-play" aria-label={snapshot.isPlaying ? 'Duraklat' : 'Oynat'} disabled={disabled} onClick={() => { void dispatch({ type: snapshot.isPlaying ? 'pause' : 'play' }) }}><MobileIcon name={snapshot.isPlaying ? 'pause' : 'play'} /></button>
              <button type="button" className="mobile-icon-button" aria-label="Sonraki" disabled={!canSkip} onClick={() => { void dispatch({ type: 'next' }) }}><MobileIcon name="next" /></button>
            </div>
            <div className="mobile-player-actions">
              <button type="button" className="mobile-icon-button" aria-label="Karıştır" aria-pressed={snapshot.shuffle} disabled={disabled}
                onClick={() => { void dispatch({ type: 'setShuffle', enabled: !snapshot.shuffle }) }}><MobileIcon name="shuffle" /></button>
              <button type="button" className="mobile-icon-button" aria-label={`Tekrar modu: ${repeatLabels[snapshot.repeat]}`} title={repeatLabels[snapshot.repeat]}
                aria-pressed={snapshot.repeat !== 'off'} disabled={disabled} onClick={() => { void dispatch({ type: 'setRepeat', mode: nextRepeat[snapshot.repeat] }) }}>
                <MobileIcon name="repeat" />
                {snapshot.repeat !== 'off' && <span aria-hidden="true">{snapshot.repeat === 'one' ? '1' : `${snapshot.repeatPass + 1}/2`}</span>}
              </button>
              <button type="button" className="mobile-icon-button" aria-label="Ses düzeyi" aria-haspopup="dialog" aria-expanded={volumeOpen}
                onClick={() => setVolumeOpen(true)}><MobileIcon name={snapshot.volume === 0 ? 'muted' : 'volume'} /></button>
              <button type="button" className="mobile-icon-button" aria-label="Çalma sırasını aç" onClick={onOpenQueue}><MobileIcon name="queue" /></button>
            </div>
          </div>
          {volumeOpen && (
            <MobileDialog title="Uygulama sesi" className="mobile-volume-sheet" cancelLabel="Bitti" busy={false} onCancel={() => setVolumeOpen(false)}>
              <div className="mobile-volume-control">
                <MobileIcon name={snapshot.volume === 0 ? 'muted' : 'volume'} />
                <RangeControl label="Uygulama ses düzeyi" value={snapshot.volume} valueText={percent} max={1} step={0.05}
                  disabled={disabled} onCommit={(volume) => dispatch({ type: 'setVolume', volume })} />
                <span>{percent(snapshot.volume)}</span>
              </div>
              {error && <p className="mobile-error" role="alert">{error}</p>}
            </MobileDialog>
          )}
        </div>
      )}
      {((error && !volumeOpen) || snapshot.error) && <p className="mobile-error" role="alert">{error ?? snapshot.error}</p>}
      {favoriteError && <p className="mobile-error" role="alert">{favoriteError}</p>}
      {snapshot.restoring && <p role="status">Son çalma sıran yükleniyor…</p>}
    </>
  )
}
