import type { MusicTrack, Playlist, PlaylistTrack } from './melodify'

type CloudPlaylistTrack = Omit<PlaylistTrack, 'filePath'>
export type CloudPlaylist = Omit<Playlist, 'tracks'> & { tracks: CloudPlaylistTrack[] }

export function reconcileCloudPlaylists(local: CloudPlaylist[], remote: CloudPlaylist[], removed: ReadonlySet<string>) {
  const localById = new Map(local.map((playlist) => [playlist.id, playlist]))
  const remoteById = new Map(remote.map((playlist) => [playlist.id, playlist]))
  const isNewer = (playlist: CloudPlaylist, other: CloudPlaylist | undefined) =>
    !other || Date.parse(playlist.updatedAt) > Date.parse(other.updatedAt)
  return {
    upload: local.filter((playlist) => !removed.has(playlist.id) && isNewer(playlist, remoteById.get(playlist.id))),
    restore: remote.filter((playlist) => !removed.has(playlist.id) && isNewer(playlist, localById.get(playlist.id))),
  }
}

const youtubeIdPattern = /^[A-Za-z0-9_-]{11}$/
const comparable = (value: string) => value.replace(/\\/g, '/').toLowerCase()

export function playlistVideoId(track: CloudPlaylistTrack) {
  return typeof track.youtubeId === 'string' && youtubeIdPattern.test(track.youtubeId)
    ? track.youtubeId
    : track.fileName.match(/\[([A-Za-z0-9_-]{11})\]\.[^.]+$/)?.[1]
}

type TrackResolver = (track: CloudPlaylistTrack & { filePath?: string }) => MusicTrack | undefined

export function createPlaylistTrackResolver(library: MusicTrack[]): TrackResolver {
  const paths = new Map<string, MusicTrack>()
  const videos = new Map<string, MusicTrack>()
  const names = new Map<string, MusicTrack | null>()
  for (const track of library) {
    const name = track.fileName.toLowerCase()
    paths.set(comparable(track.filePath), track)
    if (track.youtubeId && !videos.has(track.youtubeId)) videos.set(track.youtubeId, track)
    names.set(name, names.has(name) ? null : track)
  }

  return (track) => {
    const videoId = playlistVideoId(track)
    const exact = track.filePath ? paths.get(comparable(track.filePath)) : undefined
    if (exact && (!videoId || exact.youtubeId === videoId)) return exact
    if (videoId) return videos.get(videoId)
    return names.get(track.fileName.toLowerCase()) ?? undefined
  }
}

function plainFileName(value: string) {
  return value.split(/[/\\]/).pop() ?? ''
}

export function toCloudPlaylist(playlist: Playlist, resolveTrack: TrackResolver): CloudPlaylist {
  const { id, name, description, createdAt, updatedAt } = playlist
  return {
    id, name, description, createdAt, updatedAt,
    tracks: playlist.tracks.map((track) => ({
      title: track.title,
      fileName: plainFileName(track.fileName),
      extension: track.extension,
      addedAt: track.addedAt,
      youtubeId: resolveTrack(track)?.youtubeId ?? playlistVideoId(track),
    })),
  }
}

export function parseCloudPlaylist(value: unknown): CloudPlaylist {
  const playlist = value as CloudPlaylist | null
  if (!playlist || typeof playlist.id !== 'string' || !playlist.id.trim() ||
      typeof playlist.name !== 'string' || !playlist.name.trim() ||
      typeof playlist.createdAt !== 'string' || !Number.isFinite(Date.parse(playlist.createdAt)) ||
      typeof playlist.updatedAt !== 'string' || !Number.isFinite(Date.parse(playlist.updatedAt)) ||
      !Array.isArray(playlist.tracks)) {
    throw new Error('Bulut çalma listesi geçersiz.')
  }

  const { id, name, description, createdAt, updatedAt, tracks } = playlist
  return {
    id, name, createdAt: new Date(createdAt).toISOString(), updatedAt: new Date(updatedAt).toISOString(),
    description: typeof description === 'string' ? description : '',
    tracks: tracks.map((track) => {
      if (!track || typeof track.title !== 'string' || typeof track.fileName !== 'string') {
        throw new Error('Bulut çalma listesindeki parça geçersiz.')
      }
      return {
        title: track.title,
        fileName: plainFileName(track.fileName),
        extension: typeof track.extension === 'string' ? track.extension : undefined,
        addedAt: typeof track.addedAt === 'string' && Number.isFinite(Date.parse(track.addedAt)) ? new Date(track.addedAt).toISOString() : undefined,
        youtubeId: playlistVideoId(track),
      }
    }),
  }
}
