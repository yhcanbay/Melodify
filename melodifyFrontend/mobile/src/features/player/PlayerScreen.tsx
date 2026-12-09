import { useEffect, useState } from 'react'
import type { MobilePlaybackSnapshot } from '../../../../src/shared/mobile'
import { FeaturePlaceholder } from '../../components/FeaturePlaceholder'
import { MobileIcon } from '../../components/MobileIcon'
import { mobilePlatform } from '../../platform'
import { usePlaybackCommand } from './usePlaybackCommand'
import { TrackArtwork } from '../../components/TrackArtwork'
import { RangeControl } from '../../components/RangeControl'

function time(value: number) {
  const seconds = Math.floor(value / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function PlayerScreen({ snapshot }: { snapshot: MobilePlaybackSnapshot }) {
  const { dispatch, pending, error } = usePlaybackCommand()
  const track = snapshot.queue.find((item) => item.id === snapshot.currentTrackId)
  const disabled = pending || snapshot.restoring || !track
  const [sample, setSample] = useState<{ snapshot: MobilePlaybackSnapshot; positionMs: number } | null>(null)
  const positionMs = sample?.snapshot === snapshot ? sample.positionMs : snapshot.positionMs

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
          <div className="mobile-player-track">
            <TrackArtwork className="mobile-player-art" track={track} />
            <div className="mobile-player-meta">
              <h2 title={track.title}>{track.title}</h2>
              <p title={track.artist ?? track.fileName}>{track.artist ?? 'Bilinmeyen sanatçı'}</p>
              {snapshot.repeat === 'once' && <p>{snapshot.repeatPass === 0 ? 'İlk çalma' : 'İkinci çalma'}</p>}
            </div>
          </div>
          <div className="mobile-player-timeline">
            <RangeControl key={track.id} label="Parça konumu" value={positionMs} max={snapshot.durationMs || 1} disabled={disabled || !snapshot.durationMs} onCommit={(positionMs) => dispatch({ type: 'seek', positionMs })} />
            <div><span>{time(positionMs)}</span><span>{time(snapshot.durationMs)}</span></div>
          </div>
          <div className="mobile-playback-buttons">
            <button className="mobile-icon-button" aria-label="Önceki" disabled={disabled} onClick={() => { void dispatch({ type: 'previous' }) }}><MobileIcon name="previous" /></button>
            <button className="mobile-icon-button mobile-primary-play" aria-label={snapshot.isPlaying ? 'Duraklat' : 'Oynat'} disabled={disabled} onClick={() => { void dispatch({ type: snapshot.isPlaying ? 'pause' : 'play' }) }}><MobileIcon name={snapshot.isPlaying ? 'pause' : 'play'} /></button>
            <button className="mobile-icon-button" aria-label="Sonraki" disabled={disabled} onClick={() => { void dispatch({ type: 'next' }) }}><MobileIcon name="next" /></button>
          </div>
          <label>Tekrar<select aria-label="Tekrar modu" value={snapshot.repeat} disabled={disabled} onChange={(event) => { void dispatch({ type: 'setRepeat', mode: event.target.value as MobilePlaybackSnapshot['repeat'] }) }}><option value="off">Kapalı</option><option value="once">Her parça iki kez</option><option value="one">Sürekli aynı parça</option></select></label>
          <button className="mobile-action-button" disabled={disabled} aria-pressed={snapshot.shuffle} onClick={() => { void dispatch({ type: 'setShuffle', enabled: !snapshot.shuffle }) }}>Karıştırma {snapshot.shuffle ? 'açık' : 'kapalı'}</button>
          <label>Uygulama sesi · %{Math.round(snapshot.volume * 100)}<RangeControl label="Uygulama ses düzeyi" value={snapshot.volume} max={1} step={0.05} disabled={disabled} onCommit={(volume) => dispatch({ type: 'setVolume', volume })} /></label>
        </div>
      )}
      {(error || snapshot.error) && <p className="mobile-error" role="alert">{error ?? snapshot.error}</p>}
      {snapshot.restoring && <p role="status">Son çalma sıran yükleniyor…</p>}
    </>
  )
}
