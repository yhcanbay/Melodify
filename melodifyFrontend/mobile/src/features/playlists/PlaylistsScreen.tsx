import { useMemo, useState } from 'react'
import type { MobileLibrarySnapshot, MobilePlaylist, MobilePlaylistCommand, MobilePlaylistsSnapshot, MobileTrack } from '../../../../src/shared/mobile'
import { FeaturePlaceholder } from '../../components/FeaturePlaceholder'
import { MobileDialog } from '../../components/MobileDialog'
import { MobileIcon } from '../../components/MobileIcon'
import { TrackArtwork } from '../../components/TrackArtwork'
import { mobilePlatform } from '../../platform'
import { describePlatformError } from '../../platform/errors'
import { QueueList } from '../player/QueueList'
import { restoreLibraryTracks, watchUrl } from '../transfer/libraryTransfer'
import { PlaylistEditor } from './PlaylistEditor'
import { playablePlaylist, playlistContains, playlistRowId, playlistRows } from './playlistTracks'
import type { useMobilePlaylists } from './useMobilePlaylists'

function PlaylistCover({ playlist, tracks, accessible }: { playlist: MobilePlaylist; tracks: Map<string, MobileTrack>; accessible: boolean }) {
  const covers = [...new Set(playlist.entries ? playlist.entries.flatMap(({ trackId }) => trackId ?? []) : playlist.trackIds)]
    .flatMap((id) => tracks.get(id) ?? []).filter((track) => track.access === 'available').slice(0, 4)
  if (covers.length < 2) return <TrackArtwork className="mobile-playlist-art" track={covers[0]} accessible={accessible} />
  return <span className="mobile-playlist-art mobile-playlist-collage">{covers.map((track) => <TrackArtwork key={track.id} track={track} accessible={accessible} />)}</span>
}

export function PlaylistsScreen({ snapshot, library, selectedId, onOpen, cloud, cloudConfigured, onOpenSettings, downloadBusy, engineReady }: {
  snapshot: MobilePlaylistsSnapshot
  library: MobileLibrarySnapshot
  selectedId: string | null
  onOpen: (id: string) => void
  cloud: ReturnType<typeof useMobilePlaylists>
  cloudConfigured: boolean
  onOpenSettings: () => void
  downloadBusy: boolean
  engineReady: boolean
}) {
  const [dialog, setDialog] = useState<'create' | 'edit' | 'delete' | 'add' | 'options' | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const [query, setQuery] = useState('')
  const [removeQuery, setRemoveQuery] = useState('')
  const selected = snapshot.playlists.find((playlist) => playlist.id === selectedId)
  const trackMap = useMemo(() => new Map(library.tracks.map((track) => [track.id, track])), [library.tracks])
  const tracks = selected ? playlistRows(selected, trackMap) : []
  const playable = playablePlaylist(tracks)
  const missing = tracks.filter((track) => track.access === 'missing')
  const canDownload = missing.some((track) => track.youtubeId)
  const folder = library.folder
  const accessible = folder?.access === 'granted'
  const busy = pending || cloud.busy
  const candidates = dialog === 'add' && selected ? library.tracks.filter((track) => track.access === 'available' && !playlistContains(selected, track) && `${track.title} ${track.artist ?? ''}`.toLocaleLowerCase('tr').includes(query.toLocaleLowerCase('tr'))) : []
  const removable = tracks.filter((track) => track.title.toLocaleLowerCase('tr').includes(removeQuery.toLocaleLowerCase('tr')))

  async function perform(action: () => Promise<unknown>) {
    setPending(true)
    setError(null)
    try { await action(); return true } catch (failure) { setError(describePlatformError(failure)); return false }
    finally { setPending(false) }
  }

  function dispatch(command: MobilePlaylistCommand) {
    if (!folder) return Promise.resolve(false)
    return perform(() => mobilePlatform.playlists.dispatch({ ...command, libraryId: folder.id }))
  }

  function openDialog(value: typeof dialog) { setError(null); setQuery(''); setDialog(value) }

  async function play(shuffle: boolean, startId?: string) {
    if (!playable.length) return
    const queue = [...playable]
    if (shuffle) {
      for (let index = queue.length - 1; index > 0; index--) {
        const other = Math.floor(Math.random() * (index + 1))
        ;[queue[index], queue[other]] = [queue[other], queue[index]]
      }
    }
    await perform(() => mobilePlatform.playback.dispatch({ type: 'loadQueue', tracks: queue, startTrackId: startId ?? queue[0].id, shuffled: shuffle }))
  }

  function selectTrack(id: string) {
    const track = tracks.find((item) => playlistRowId(item) === id)
    if (track?.access === 'available') void play(false, track.id)
  }

  async function downloadMissing() {
    if (!folder || !canDownload) return
    const known = missing.flatMap((track) => track.youtubeId ? [{ ...track, extension: 'mp3', webpageUrl: watchUrl(track.youtubeId) }] : [])
    await perform(async () => {
      const report = await restoreLibraryTracks(known, folder.id, { onProgress: setStatus })
      setStatus(`${report.saved} indirildi · ${report.skipped} atlandı · ${report.failed} başarısız${report.canceled ? ' · İptal edildi' : ''}`)
      if (report.firstError) setError(report.firstError)
    })
  }

  async function deletePlaylist(playlist: MobilePlaylist) {
    if (!folder) return
    const deleted = await perform(() => cloud.remove(playlist.id, folder.id))
    if (deleted) setDialog(null)
  }

  if (snapshot.availability.state !== 'available') {
    return <FeaturePlaceholder icon="playlists" title="Çalma listeleri" description="Kayıtlı çalma listeleri burada görünür." availability={snapshot.availability} />
  }

  return (
    <>
      {selectedId && !selected && <p role="status">Bu liste kaldırılmış veya başka bir kitaplığa ait olabilir.</p>}
      {!selectedId && (
        <>
          <button type="button" className="mobile-action-button" disabled={busy || !accessible} onClick={() => openDialog('create')}>Yeni liste</button>
          {!folder && <p>Liste oluşturmak için önce kitaplık klasörünü seç.</p>}
          {cloudConfigured && (
            <details className="mobile-settings-card">
              <summary>Bulut çalma listeleri</summary>
              {cloud.signedIn ? (
                <button className="mobile-action-button" disabled={busy || !accessible} onClick={() => { void cloud.restore() }}>Buluttan geri yükle</button>
              ) : <button className="mobile-action-button" onClick={onOpenSettings}>Bulut için giriş yap</button>}
              {cloud.syncState?.status && <p role="status">{cloud.syncState.status}</p>}
              {cloud.syncState?.error && <p role="alert">{cloud.syncState.error}</p>}
              {cloud.status && <p role={cloud.status.error ? 'alert' : 'status'}>{cloud.status.text}</p>}
            </details>
          )}
          <ul className="mobile-playlist-cards" aria-label="Çalma listeleri">
            {snapshot.playlists.map((playlist) => <li key={playlist.id}><button type="button" onClick={() => onOpen(playlist.id)}>
              <PlaylistCover playlist={playlist} tracks={trackMap} accessible={accessible} />
              <span className="mobile-playlist-card-copy"><strong>{playlist.name}</strong><small>{playlist.trackIds.length} parça</small>{playlist.description && <span>{playlist.description}</span>}</span>
              <MobileIcon name="back" />
            </button></li>)}
          </ul>
          {!snapshot.playlists.length && <p>Henüz listen yok. İlk listeni oluşturarak başlayabilirsin.</p>}
        </>
      )}
      {selected && (
        <>
          {selected.description && <p className="mobile-description">{selected.description}</p>}
          <p className="mobile-list-status">{selected.trackIds.length} parça · {playable.length} oynatılabilir</p>
          <div className="mobile-button-row mobile-playlist-actions">
            <button className="mobile-action-button" disabled={busy || !playable.length || !accessible} onClick={() => { void play(false) }}>Çal</button>
            <button className="mobile-action-button" disabled={busy || playable.length < 2 || !accessible} onClick={() => { void play(true) }}>Karışık çal</button>
            <button type="button" className="mobile-icon-button" aria-label="Liste seçenekleri" aria-haspopup="dialog" onClick={() => openDialog('options')}><MobileIcon name="more" /></button>
            {canDownload && <button className="mobile-action-button" disabled={busy || downloadBusy || !accessible || !engineReady} onClick={() => { void downloadMissing() }}>Eksik parçaları indir</button>}
          </div>
          {missing.length > 0 && <p className="mobile-list-status">{missing.length} parça bu cihazda eksik.</p>}
          {tracks.length > 0 && <QueueList key={selected.id} tracks={tracks} pending={busy || !accessible} onSelect={selectTrack} onReorder={(trackIds) => { void dispatch({ type: 'reorder', playlistId: selected.id, trackIds }) }} />}
          <details className="mobile-settings-card"><summary>Listeden parça çıkar</summary><label className="mobile-form">Listede parça ara<input type="search" value={removeQuery} onChange={(event) => setRemoveQuery(event.target.value)} /></label>{removable.slice(0, 50).map((track) => <button key={playlistRowId(track)} className="mobile-action-button" disabled={busy || !accessible} onClick={() => { void dispatch({ type: 'removeTrack', playlistId: selected.id, trackId: playlistRowId(track) }) }}>{track.title} çıkar</button>)}{removable.length > 50 && <p>Daha fazla parça için aramanı daralt.</p>}</details>
        </>
      )}
      {status && <p role="status">{status}</p>}
      {error && !dialog && <p className="mobile-error" role="alert">{error}</p>}
      {dialog === 'options' && selected && <MobileDialog title="Liste seçenekleri" busy={busy} cancelLabel="Kapat" onCancel={() => setDialog(null)}>
        <div className="mobile-button-row">
          <button className="mobile-action-button" disabled={busy || !accessible} onClick={() => openDialog('edit')}>Düzenle</button>
          <button className="mobile-action-button" disabled={busy || !accessible} onClick={() => openDialog('add')}>Parça ekle</button>
          <button className="mobile-action-button" disabled={busy || !accessible} onClick={() => openDialog('delete')}>Listeyi sil</button>
        </div>
      </MobileDialog>}
      {(dialog === 'create' || (dialog === 'edit' && selected)) && <PlaylistEditor key={dialog} playlist={dialog === 'edit' ? selected! : null} pending={busy} error={error} onCancel={() => setDialog(null)} onSave={(name, description) => dispatch(dialog === 'edit' ? { type: 'update', playlistId: selected!.id, name, description } : { type: 'create', libraryId: folder!.id, name, description })} />}
      {dialog === 'delete' && selected && <MobileDialog title="Liste silinsin mi?" busy={busy} onCancel={() => setDialog(null)}><p>“{selected.name}” listesi kaldırılacak. Ses dosyaları korunur.</p>{cloud.signedIn && <p>Bulut yedeği de hesabından kaldırılacak.</p>}{error && <p role="alert">{error}</p>}<button className="mobile-action-button" disabled={busy} onClick={() => { void deletePlaylist(selected) }}>Listeyi silmeyi onayla</button></MobileDialog>}
      {dialog === 'add' && selected && <MobileDialog title="Listeye parça ekle" busy={busy} onCancel={() => setDialog(null)}><label className="mobile-form">Parça ara<input type="search" autoFocus value={query} onChange={(event) => setQuery(event.target.value)} /></label><p>{candidates.length} uygun parça</p><ul className="mobile-picker-list">{candidates.slice(0, 50).map((track) => <li key={track.id}><button className="mobile-action-button" disabled={busy} onClick={() => { void dispatch({ type: 'addTrack', playlistId: selected.id, trackId: track.id }) }}>{track.title} ekle</button></li>)}</ul>{candidates.length > 50 && <p>Daha fazla parça için aramanı daralt.</p>}{error && <p role="alert">{error}</p>}</MobileDialog>}
    </>
  )
}
