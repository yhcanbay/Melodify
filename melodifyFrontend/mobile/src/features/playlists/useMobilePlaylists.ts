import { useMemo, useRef, useState } from 'react'
import type { CloudPlaylist } from '../../../../src/shared/cloudPlaylists'
import type { MobileSnapshot } from '../../../../src/shared/mobile'
import { projectUrl } from '../../../../src/supabaseClient'
import { useCloudPlaylistSync } from '../../../../src/useCloudPlaylists'
import type { CloudPlaylistRemovals } from '../../../../src/useCloudPlaylists'
import { mobilePlatform } from '../../platform'
import { describePlatformError } from '../../platform/errors'
import { playlistBackup } from './playlistTracks'

const outbox: CloudPlaylistRemovals = {
  async pending(userId) {
    const { ids } = await mobilePlatform.playlists.getPendingRemovals({ projectUrl, userId })
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !id.trim())) throw new Error('Bekleyen liste silmeleri okunamadı.')
    return ids
  },
  acknowledge: (userId, ids) => mobilePlatform.playlists.markRemovalsSynced({ projectUrl, userId, ids }),
}

export function useMobilePlaylists(userId: string | undefined, snapshot: MobileSnapshot | null) {
  const folder = snapshot?.library.folder
  const folderId = folder?.access === 'granted' ? folder.id : undefined
  const owner = useRef({ userId, folderId })
  owner.current = { userId, folderId }
  const serialized = snapshot?.playlists.availability.state === 'available' && folderId ? JSON.stringify(
    snapshot.playlists.playlists.filter((playlist) => playlist.libraryId === folderId).flatMap((playlist) => playlistBackup(playlist) ?? []),
  ) : null
  const backups = useMemo(() => serialized === null ? null : JSON.parse(serialized) as CloudPlaylist[], [serialized])
  const sync = useCloudPlaylistSync(userId, backups, outbox)
  const restoring = useRef(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<{ userId: string; folderId: string; text: string; error?: boolean } | null>(null)

  async function restore() {
    if (!userId || !folderId || restoring.current) return
    restoring.current = true
    setBusy(true)
    setStatus(null)
    try {
      const remote = await sync.fetchPlaylists()
      if (owner.current.userId !== userId || owner.current.folderId !== folderId) return
      const playlists = remote.map((playlist) => ({ ...playlist,
        createdAt: new Date(playlist.createdAt).toISOString(), updatedAt: new Date(playlist.updatedAt).toISOString(),
        tracks: playlist.tracks.map((track) => ({ ...track, addedAt: track.addedAt && Number.isFinite(Date.parse(track.addedAt))
          ? new Date(track.addedAt).toISOString() : undefined })),
      }))
      const { restored } = await mobilePlatform.playlists.restoreCloud({ libraryId: folderId, playlists })
      setStatus({ userId, folderId, text: restored ? `${restored} çalma listesi geri yüklendi.` : 'Geri yüklenecek yeni liste yok.' })
    } catch (cause) {
      setStatus({ userId, folderId, text: describePlatformError(cause), error: true })
    } finally {
      restoring.current = false
      setBusy(false)
    }
  }

  return {
    signedIn: Boolean(userId), syncState: sync.state, restore, busy,
    remove: (playlistId: string, libraryId: string) => mobilePlatform.playlists.dispatch({
      type: 'delete', playlistId, libraryId, ...(userId ? { cloudAccount: { projectUrl, userId } } : {}),
    }),
    status: status?.userId === userId && status?.folderId === folderId ? status : null,
  }
}
