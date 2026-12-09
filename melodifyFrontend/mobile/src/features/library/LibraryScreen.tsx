import { useMemo, useState } from 'react'
import type { MobileLibrarySnapshot, MobileTrack } from '../../../../src/shared/mobile'
import { FeaturePlaceholder } from '../../components/FeaturePlaceholder'
import { MobileDialog } from '../../components/MobileDialog'
import { mobilePlatform } from '../../platform'
import { describePlatformError } from '../../platform/errors'
import { VirtualTrackList } from './VirtualTrackList'

const accessMessages = {
  revoked: 'Kitaplık izni kaldırılmış. Erişmek için klasörü yeniden seç.',
  missing: 'Kitaplık klasörü bulunamıyor. Taşınmış veya silinmiş olabilir. Son kayıtların korunuyor.',
  unmounted: 'Kitaplığın bulunduğu depolama bağlı değil. SD kartı kontrol edip yeniden tara.',
  granted: '',
}
const trackOrder = new Intl.Collator('tr')

export function LibraryScreen({ snapshot, currentTrackId, onCloudRemove }: {
  snapshot: MobileLibrarySnapshot; currentTrackId: string | null; onCloudRemove?: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('title')
  const [pending, setPending] = useState(false)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [options, setOptions] = useState<MobileTrack | null>(null)
  const orderedTracks = useMemo(() => [...snapshot.tracks].sort((a, b) => {
    if (sort === 'modified') return b.modifiedTimeMs - a.modifiedTimeMs
    return sort === 'path' ? trackOrder.compare(a.relativePath, b.relativePath) : trackOrder.compare(a.title, b.title)
  }), [snapshot.tracks, sort])
  const tracks = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('tr')
    return needle ? orderedTracks.filter((track) =>
      [track.title, track.artist, track.album, track.relativePath].join(' ').toLocaleLowerCase('tr').includes(needle)) : orderedTracks
  }, [orderedTracks, query])
  const busy = pending || snapshot.scanning

  async function perform(action: () => Promise<unknown>) {
    setPending(true)
    setError(null)
    try { await action() } catch (failure) { setError(describePlatformError(failure)) }
    finally { setPending(false) }
  }

  async function play(trackId: string) {
    const playable = tracks.filter((track) => track.access === 'available')
    setStarting(true)
    try { await perform(() => mobilePlatform.playback.dispatch({ type: 'loadQueue', tracks: playable, startTrackId: trackId })) }
    finally { setStarting(false) }
  }

  async function trash(track: MobileTrack) {
    await perform(async () => {
      const result = await mobilePlatform.library.trashTrack({ trackId: track.id, libraryId: track.libraryId })
      setOptions(null)
      if (!result.canceled && result.removedVideoId) onCloudRemove?.(result.removedVideoId)
    })
  }

  return (
    <div className="mobile-library-screen">
      {snapshot.availability.state !== 'available' ? (
        <FeaturePlaceholder icon="library" title="Kitaplık erişimi" description="Müzik klasörünü Android uygulamasından seç." availability={snapshot.availability} />
      ) : (
        <>
          {snapshot.folder && (
            <div className="mobile-library-filters">
              <input id="library-query" aria-label="Kitaplıkta ara" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Parça, sanatçı, albüm" />
              <select id="library-sort" aria-label="Parçaları sırala" value={sort} onChange={(event) => setSort(event.target.value)}>
                <option value="title">Parça adı</option><option value="modified">En yeni</option><option value="path">Klasör ve dosya</option>
              </select>
            </div>
          )}
          <details className="mobile-library-folder" key={snapshot.folder?.id ?? 'no-folder'} open={!snapshot.folder}>
            <summary>{snapshot.folder ? `Klasör · ${snapshot.folder.name}` : 'Müzik klasörü'}</summary>
            <div className="mobile-button-row">
              <button type="button" className="mobile-action-button" disabled={busy} onClick={() => { void perform(() => mobilePlatform.library.pickFolder()) }}>{snapshot.folder ? 'Klasörü değiştir' : 'Klasör seç'}</button>
              {snapshot.folder && <button type="button" className="mobile-action-button" disabled={busy} onClick={() => { void perform(() => mobilePlatform.library.scan()) }}>Yeniden tara</button>}
            </div>
          </details>
          {snapshot.folder && snapshot.folder.access !== 'granted' && <p className="mobile-error" role="alert">{accessMessages[snapshot.folder.access]}</p>}
          {(error || snapshot.error) && <p className="mobile-error" role="alert">{error ?? snapshot.error}</p>}
          <p className="mobile-list-status" role="status">
            {starting ? 'Parça açılıyor…' : snapshot.scanning ? 'Kitaplık okunuyor…' : snapshot.folder ? `${tracks.length} parça${query ? ' bulundu' : ''}` : ''}
          </p>
          {snapshot.folder && (
            <>
              {tracks.length > 0 && <VirtualTrackList tracks={tracks} currentTrackId={currentTrackId} accessible={snapshot.folder.access === 'granted'} disabled={busy} onPlay={(id) => { void play(id) }} onTrackOptions={mobilePlatform.kind === 'android' ? setOptions : undefined} resetKey={`${snapshot.folder.id}:${query}:${sort}`} />}
              {!tracks.length && !busy && <p>{query ? 'Aramana uygun parça bulunamadı.' : 'Bu klasörde desteklenen ses dosyası bulunamadı.'}</p>}
            </>
          )}
        </>
      )}
      {options && (
        <MobileDialog title={options.title} busy={pending} onCancel={() => setOptions(null)}>
          <p>Android bu parçayı çöp kutusuna taşımadan önce onay ister.</p>
          {onCloudRemove && options.youtubeId && <p>Bu, kitaplıktaki son kopyaysa parça bulut hesabından da kaldırılır.</p>}
          {error && <p role="alert">{error}</p>}
          <button className="mobile-action-button" disabled={pending} onClick={() => { void trash(options) }}>Çöp kutusuna taşı</button>
        </MobileDialog>
      )}
    </div>
  )
}
