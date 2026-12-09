import { useMemo } from 'react'
import type { CloudPlaylist } from '../../../../src/shared/cloudPlaylists'
import type { MobileSnapshot } from '../../../../src/shared/mobile'
import { projectUrl } from '../../../../src/supabaseClient'
import { useCloudPlaylistSync } from '../../../../src/useCloudPlaylists'
import type { CloudPlaylistRemovals } from '../../../../src/useCloudPlaylists'
import { mobilePlatform } from '../../platform'
import { playlistBackup } from './playlistTracks'

const outbox: CloudPlaylistRemovals = {
  async pending(userId) {
    const { ids } = await mobilePlatform.playlists.getPendingRemovals({ projectUrl, userId })
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !id.trim())) throw new Error('Bekleyen liste silmeleri okunamadı.')
    return ids
  },
  acknowledge: (userId, ids) => mobilePlatform.playlists.markRemovalsSynced({ projectUrl, userId, ids }),
}

async function applyRemote(libraryId: string, userId: string, playlists: CloudPlaylist[], signal: AbortSignal) {
  for (let index = 0; index < playlists.length; index += 50) {
    signal.throwIfAborted()
    await mobilePlatform.playlists.restoreCloud({ libraryId, projectUrl, userId, playlists: playlists.slice(index, index + 50) })
  }
}

export function useMobilePlaylists(userId: string | undefined, snapshot: MobileSnapshot | null, accountReady: boolean) {
  const folder = snapshot?.library.folder
  const folderId = folder?.access === 'granted' ? folder.id : ''
  const serialized = snapshot?.playlists.availability.state === 'available' && folderId ? JSON.stringify(
    snapshot.playlists.playlists.filter((playlist) => playlist.libraryId === folderId).flatMap((playlist) => playlistBackup(playlist) ?? []),
  ) : null
  const backups = useMemo(() => serialized === null ? null : JSON.parse(serialized) as CloudPlaylist[], [serialized])
  const sync = useCloudPlaylistSync(accountReady ? userId : undefined, backups, { folder: folderId, applyRemote, outbox })

  return {
    signedIn: Boolean(userId), syncState: sync.state, refresh: sync.refresh,
    busy: !!userId && (!accountReady || sync.state?.busy === true),
    remove: (playlistId: string, libraryId: string) => mobilePlatform.playlists.dispatch({
      type: 'delete', playlistId, libraryId, ...(userId ? { cloudAccount: { projectUrl, userId } } : {}),
    }),
  }
}
