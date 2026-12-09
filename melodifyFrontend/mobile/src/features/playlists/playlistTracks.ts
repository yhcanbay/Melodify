import type { CloudPlaylist } from '../../../../src/shared/cloudPlaylists'
import type { MobilePlaylist, MobileTrack } from '../../../../src/shared/mobile'

export type PlaylistRow = MobileTrack & { entryId?: string }
export const playlistRowId = (track: PlaylistRow) => track.entryId ?? track.id

export function playlistRows(playlist: MobilePlaylist, tracks: ReadonlyMap<string, MobileTrack>): PlaylistRow[] {
  if (!playlist.entries) return playlist.trackIds.flatMap((id) => tracks.get(id) ?? [])
  return playlist.entries.map((entry) => {
    const track = entry.trackId ? tracks.get(entry.trackId) : undefined
    if (track) return { ...track, entryId: entry.id }
    return {
      id: entry.id, entryId: entry.id, title: entry.title, fileName: entry.fileName, libraryId: playlist.libraryId,
      contentUri: '', relativePath: entry.fileName, artist: null, durationMs: null, youtubeId: entry.youtubeId,
      access: 'missing', modifiedTimeMs: 0, sizeBytes: 0,
    }
  })
}

export function playablePlaylist(tracks: PlaylistRow[]) {
  const unique = new Set<string>()
  return tracks.filter((track) => {
    if (track.access !== 'available' || unique.has(track.id)) return false
    unique.add(track.id)
    return true
  })
}

export function playlistContains(playlist: MobilePlaylist, track: MobileTrack) {
  return playlist.entries ? playlist.entries.some((entry) => entry.trackId === track.id ||
    (track.youtubeId !== null && entry.youtubeId === track.youtubeId)) : playlist.trackIds.includes(track.id)
}

export function playlistBackup(playlist: MobilePlaylist): CloudPlaylist | null {
  if (!playlist.entries) return null
  return {
    id: playlist.id, name: playlist.name, description: playlist.description,
    createdAt: playlist.createdAt, updatedAt: playlist.updatedAt,
    tracks: playlist.entries.map((entry) => ({
      title: entry.title, fileName: entry.fileName.split(/[/\\]/).pop() ?? '', extension: entry.extension,
      addedAt: entry.addedAt ?? undefined, youtubeId: entry.youtubeId ?? undefined,
    })),
  }
}
