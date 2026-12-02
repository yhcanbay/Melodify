import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react'
import './App.css'
import './Studio.css'
import './Appearance.css'
import { AmbientBackdrop, GrainField, GradientText, SpotlightCard } from './components/VisualEffects'
import { AppearanceControls } from './components/AppearanceControls'
import { CloudLibraryPanel } from './components/CloudLibraryPanel'
import { ListeningHistoryPage } from './components/ListeningHistoryPage'
import { useCloudLibrary } from './useCloudLibrary'
import { useCloudPlaylists } from './useCloudPlaylists'
import { useListeningHistory } from './useListeningHistory'
import { createPlaylistTrackResolver, playlistVideoId } from './shared/cloudPlaylists'
import type { DownloadResult, ExportedTrack, ImportProgress, LibrarySnapshot, MediaCommand, MusicTrack, Playlist, PlaylistTrack, SearchResult } from './shared/melodify'

const MIME_BY_EXTENSION: Record<string, string[]> = {
  aac: ['audio/aac', 'audio/aacp'],
  flac: ['audio/flac', 'audio/x-flac'],
  m4a: ['audio/mp4', 'audio/x-m4a'],
  m4b: ['audio/mp4'],
  mp3: ['audio/mpeg'],
  oga: ['audio/ogg'],
  ogg: ['audio/ogg'],
  opus: ['audio/ogg', 'audio/opus'],
  wav: ['audio/wav', 'audio/x-wav'],
  webm: ['audio/webm'],
}

type AppTab = 'library' | 'queue' | 'search' | 'playlists' | 'playlist-detail' | 'history'
type LibrarySort = 'name-asc' | 'name-desc' | 'date-desc' | 'date-asc'
type RepeatMode = 'off' | 'once' | 'one'
type QueueDropTarget = { trackId: string; position: 'before' | 'after' }

const REPEAT_LABELS: Record<RepeatMode, string> = {
  off: 'Tekrar kapalı. Her parçayı bir kez tekrarlamak için tıkla.',
  once: 'Her parçayı bir kez tekrarla açık. Sürekli tekrarlamak için tıkla.',
  one: 'Aynı parçayı sürekli tekrarla açık. Tekrarı kapatmak için tıkla.',
}

const LIKED_PLAYLIST_NAME = 'Beğendiklerim'

type IconName =
  | 'check'
  | 'download'
  | 'edit'
  | 'folder'
  | 'heart'
  | 'library'
  | 'list'
  | 'more'
  | 'music'
  | 'next'
  | 'pause'
  | 'play'
  | 'plus'
  | 'previous'
  | 'queue'
  | 'repeat'
  | 'search'
  | 'shuffle'
  | 'trash'
  | 'upload'
  | 'volume'

const COOKIE_BROWSER_OPTIONS = [
  { value: '', label: 'Yok' },
  { value: 'firefox', label: 'Firefox (Önerilen)' },
  { value: 'chrome', label: 'Chrome (DPAPI kısıtlı)' },
  { value: 'brave', label: 'Brave (DPAPI kısıtlı)' },
  { value: 'edge', label: 'Edge (DPAPI kısıtlı)' },
  { value: 'chromium', label: 'Chromium' },
  { value: 'opera', label: 'Opera' },
]

function canPlayMime(mimeType: string) {
  if (typeof document === 'undefined') {
    return false
  }

  return document.createElement('audio').canPlayType(mimeType) !== ''
}

function isTrackPlayable(track: MusicTrack) {
  const mimeTypes = MIME_BY_EXTENSION[track.extension] ?? []
  return Boolean(track.filePath) && mimeTypes.some((mimeType) => canPlayMime(mimeType))
}

function shuffleTracks<T>(items: T[]) {
  const next = [...items]

  for (let index = next.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1))
    ;[next[index], next[swapIndex]] = [next[swapIndex], next[index]]
  }

  return next
}

function moveItem<T>(items: T[], fromIndex: number, toIndex: number) {
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) {
    return items
  }

  const next = [...items]
  const [item] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, item)
  return next
}

function formatFolderName(folderPath: string) {
  const segments = folderPath.split(/[/\\]/).filter(Boolean)
  return segments[segments.length - 1] ?? folderPath
}

function normalizeComparablePath(folderPath: string) {
  return folderPath.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

function playlistHasTrack(entry: PlaylistTrack, track: MusicTrack) {
  const videoId = playlistVideoId(entry)
  if (videoId) return videoId === track.youtubeId
  return entry.filePath
    ? normalizeComparablePath(entry.filePath) === normalizeComparablePath(track.filePath)
    : entry.fileName.toLowerCase() === track.fileName.toLowerCase()
}

function resolvePlaylistEntry(entry: PlaylistTrack, resolveTrack: ReturnType<typeof createPlaylistTrackResolver>): MusicTrack {
  return resolveTrack(entry) ?? {
    id: entry.filePath,
    title: entry.title,
    fileName: entry.fileName,
    filePath: entry.filePath,
    extension: entry.extension || 'mp3',
    youtubeId: playlistVideoId(entry),
    modifiedTimeMs: 0,
  }
}

function isCookieChallengeError(message: string) {
  return /confirm youre not a bot|confirm you're not a bot|sign in to confirm|the page needs to be reloaded/i.test(message)
}

function formatDownloadErrorMessage(message: string): string {
  if (/the page needs to be reloaded/i.test(message)) {
    return 'YouTube oturumunun yenilenmesini istedi. Firefox ile YouTube sayfasını açıp bir video oynatmayı deneyin veya çerez kaynağını "Yok" yapın.'
  }

  if (/failed to decrypt with dpapi/i.test(message)) {
    return 'Brave/Chrome gibi Chromium tarayıcıları Windows şifrelemesi (DPAPI) nedeniyle çerez paylaşımına izin vermiyor. Lütfen Ayarlar\'dan Çerez kaynağını "Firefox" olarak seçin.'
  }

  if (/http error 403/i.test(message)) {
    return 'YouTube isteği engelledi (403 Forbidden). Ayarlar\'dan Çerez kaynağını "Firefox" olarak seçerek tekrar deneyin.'
  }

  if (isCookieChallengeError(message)) {
    return 'YouTube bot doğrulaması istedi. Ayarlar\'dan Çerez kaynağı olarak "Firefox" seçip tekrar deneyin.'
  }

  return `İndirme başarısız: ${message}`
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return '0:00'
  }

  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = Math.floor(seconds % 60)
  return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`
}

function compareText(left: string, right: string) {
  return left.localeCompare(right, 'tr', { numeric: true, sensitivity: 'base' })
}

function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, JSX.Element> = {
    check: <path d="M20 6 9 17l-5-5" />,
    download: (
      <>
        <path d="M12 3v11" />
        <path d="m7 10 5 5 5-5" />
        <path d="M5 21h14" />
      </>
    ),
    edit: (
      <>
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
      </>
    ),
    folder: (
      <>
        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
      </>
    ),
    heart: <path d="M20.8 5.6c-1.7-1.8-4.5-1.8-6.2 0L12 8.2 9.4 5.6c-1.7-1.8-4.5-1.8-6.2 0-1.8 1.8-1.8 4.7 0 6.5L12 21l8.8-8.9c1.8-1.8 1.8-4.7 0-6.5Z" />,
    library: (
      <>
        <path d="M4 5h12v14H4z" />
        <path d="M8 5v14" />
        <path d="M18 7v12" />
      </>
    ),
    list: (
      <>
        <path d="M8 6h13" />
        <path d="M8 12h13" />
        <path d="M8 18h13" />
        <path d="M3 6h.01" />
        <path d="M3 12h.01" />
        <path d="M3 18h.01" />
      </>
    ),
    more: (
      <>
        <circle cx="12" cy="12" r="1.5" />
        <circle cx="12" cy="5" r="1.5" />
        <circle cx="12" cy="19" r="1.5" />
      </>
    ),
    music: (
      <>
        <path d="M9 18V5l11-2v13" />
        <circle cx="6" cy="18" r="3" />
        <circle cx="17" cy="16" r="3" />
      </>
    ),
    next: (
      <>
        <path d="m6 5 9 7-9 7V5Z" />
        <path d="M18 5v14" />
      </>
    ),
    pause: (
      <>
        <path d="M8 5v14" />
        <path d="M16 5v14" />
      </>
    ),
    play: <path d="m8 5 11 7-11 7V5Z" />,
    plus: <path d="M12 5v14M5 12h14" />,
    upload: (
      <>
        <path d="M12 17V3" />
        <path d="m7 8 5-5 5 5" />
        <path d="M5 21h14" />
      </>
    ),
    previous: (
      <>
        <path d="m18 19-9-7 9-7v14Z" />
        <path d="M6 5v14" />
      </>
    ),
    queue: (
      <>
        <path d="M4 6h16" />
        <path d="M4 12h10" />
        <path d="M4 18h7" />
        <path d="m15 16 3 3 3-3" />
      </>
    ),
    repeat: (
      <>
        <path d="m17 2 4 4-4 4" />
        <path d="M3 11V9a3 3 0 0 1 3-3h15" />
        <path d="m7 22-4-4 4-4" />
        <path d="M21 13v2a3 3 0 0 1-3 3H3" />
      </>
    ),
    search: (
      <>
        <circle cx="11" cy="11" r="8" />
        <path d="m21 21-4.3-4.3" />
      </>
    ),
    shuffle: (
      <>
        <path d="M16 3h5v5" />
        <path d="M4 20 21 3" />
        <path d="M21 16v5h-5" />
        <path d="M15 15l6 6" />
        <path d="M4 4l5 5" />
      </>
    ),
    trash: (
      <>
        <path d="M3 6h18" />
        <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
        <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
      </>
    ),
    volume: (
      <>
        <path d="M4 10v4h4l5 5V5l-5 5H4Z" />
        <path d="M16 9a5 5 0 0 1 0 6" />
        <path d="M19 6a9 9 0 0 1 0 12" />
      </>
    ),
  }

  return (
    <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {paths[name]}
    </svg>
  )
}

const coverMemoryCache = new Map<string, string | null>()
const pendingCoverCallbacks = new Map<string, Array<(url: string | null) => void>>()
let coverBatchTimer: ReturnType<typeof setTimeout> | null = null
let queuedCoverPaths: string[] = []

function subscribeTrackCover(filePath: string, callback: (url: string | null) => void): () => void {
  if (coverMemoryCache.has(filePath)) {
    callback(coverMemoryCache.get(filePath) ?? null)
    return () => {}
  }

  const existing = pendingCoverCallbacks.get(filePath)
  if (existing) {
    existing.push(callback)
  } else {
    pendingCoverCallbacks.set(filePath, [callback])
    queuedCoverPaths.push(filePath)
  }

  if (!coverBatchTimer) {
    coverBatchTimer = setTimeout(async () => {
      coverBatchTimer = null
      const batch = [...queuedCoverPaths]
      queuedCoverPaths = []

      if (batch.length === 0) return

      try {
        const results = await window.melodifyApi.loadTracksCovers(batch)
        for (const path of batch) {
          const cover = results[path] ?? null
          coverMemoryCache.set(path, cover)
          const cbs = pendingCoverCallbacks.get(path) ?? []
          pendingCoverCallbacks.delete(path)
          for (const cb of cbs) {
            cb(cover)
          }
        }
      } catch {
        for (const path of batch) {
          coverMemoryCache.set(path, null)
          const cbs = pendingCoverCallbacks.get(path) ?? []
          pendingCoverCallbacks.delete(path)
          for (const cb of cbs) {
            cb(null)
          }
        }
      }
    }, 25)
  }

  return () => {
    const list = pendingCoverCallbacks.get(filePath)
    if (list) {
      pendingCoverCallbacks.set(
        filePath,
        list.filter((cb) => cb !== callback),
      )
    }
  }
}

function TrackRowCover({
  track,
  active,
  isPlaying,
}: {
  track: MusicTrack
  active: boolean
  isPlaying: boolean
}) {
  const [coverUrl, setCoverUrl] = useState<string | null>(() => coverMemoryCache.get(track.filePath) ?? null)

  useEffect(() => {
    return subscribeTrackCover(track.filePath, (url) => {
      setCoverUrl(url)
    })
  }, [track.filePath])

  if (coverUrl) {
    return (
      <span className={`track-cover has-image${active ? ' is-active' : ''}`}>
        <img src={coverUrl} alt="" className="track-cover-img" loading="lazy" />
        <span className="track-cover-overlay">
          <Icon name={active && isPlaying ? 'pause' : 'play'} />
        </span>
      </span>
    )
  }

  return (
    <span className="track-cover">
      <Icon name={active && isPlaying ? 'pause' : 'music'} />
    </span>
  )
}

function PlaylistCoverCard({ playlist, resolveTrack, size = 'medium' }: {
  playlist: Playlist
  resolveTrack: ReturnType<typeof createPlaylistTrackResolver>
  size?: 'small' | 'medium' | 'large'
}) {
  const [covers, setCovers] = useState<string[]>([])

  useEffect(() => {
    let isMounted = true
    const uniquePaths = Array.from(new Set(playlist.tracks.map((track) =>
      resolveTrack(track)?.filePath ?? track.filePath,
    ).filter(Boolean))).slice(0, 4)
    if (uniquePaths.length === 0) {
      setCovers([])
      return
    }

    const loadedCovers: Record<number, string | null> = {}
    const unsubs: Array<() => void> = []

    uniquePaths.forEach((path, idx) => {
      const unsub = subscribeTrackCover(path, (url) => {
        if (!isMounted) return
        loadedCovers[idx] = url
        const valid = Object.values(loadedCovers).filter((u): u is string => Boolean(u))
        setCovers(valid)
      })
      unsubs.push(unsub)
    })

    return () => {
      isMounted = false
      unsubs.forEach((u) => u())
    }
  }, [playlist.tracks, resolveTrack])

  if (covers.length >= 4) {
    return (
      <div className={`playlist-cover-box size-${size} is-grid`}>
        {covers.slice(0, 4).map((url, i) => (
          <img key={i} src={url} alt="" className="playlist-cover-cell" />
        ))}
      </div>
    )
  }

  if (covers.length > 0) {
    return (
      <div className={`playlist-cover-box size-${size} has-single`}>
        <img src={covers[0]} alt="" className="playlist-cover-single-img" />
      </div>
    )
  }

  return (
    <div className={`playlist-cover-box size-${size} is-empty`}>
      <Icon name="music" />
    </div>
  )
}

function App() {
  const listeningHistory = useListeningHistory()
  const [activeTab, setActiveTab] = useState<AppTab>('library')
  const [libraryFolder, setLibraryFolder] = useState('')
  const [libraryTracks, setLibraryTracks] = useState<MusicTrack[]>([])
  const cloudLibrary = useCloudLibrary(listeningHistory.user?.id, libraryTracks)
  const [playlists, setPlaylists] = useState<Playlist[]>([])
  const [loadedPlaylistFolder, setLoadedPlaylistFolder] = useState('')
  const [isRestoringPlaylists, setIsRestoringPlaylists] = useState(false)
  const resolvePlaylistTrack = useMemo(() => createPlaylistTrackResolver(libraryTracks), [libraryTracks])
  const cloudPlaylists = useCloudPlaylists(
    listeningHistory.user?.id,
    libraryFolder && loadedPlaylistFolder === libraryFolder ? playlists : null,
    resolvePlaylistTrack,
  )
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null)
  const [playlistSearchQuery, setPlaylistSearchQuery] = useState('')
  const [isPlaylistModalOpen, setIsPlaylistModalOpen] = useState(false)
  const [editingPlaylist, setEditingPlaylist] = useState<Playlist | null>(null)
  const [playlistNameInput, setPlaylistNameInput] = useState('')
  const [playlistDescInput, setPlaylistDescInput] = useState('')
  const [isAddTracksModalOpen, setIsAddTracksModalOpen] = useState(false)
  const [addTracksFilter, setAddTracksFilter] = useState('')
  const [trackToAddToPlaylist, setTrackToAddToPlaylist] = useState<MusicTrack | null>(null)
  const [draggedPlaylistTrackIndex, setDraggedPlaylistTrackIndex] = useState<number | null>(null)
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [queue, setQueue] = useState<MusicTrack[]>([])
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isShuffled, setIsShuffled] = useState(false)
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off')
  const [isSavingLike, setIsSavingLike] = useState(false)
  const [statusMessage, setStatusMessage] = useState('Bir klasör seçerek yerel müzik kitaplığını başlat.')
  const [errorMessage, setErrorMessage] = useState('')
  const [isPlaying, setIsPlaying] = useState(false)
  const [audioSourceUrl, setAudioSourceUrl] = useState('')
  const [loadedTrackPath, setLoadedTrackPath] = useState('')
  const [downloadFolderPath, setDownloadFolderPath] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [librarySearchQuery, setLibrarySearchQuery] = useState('')
  const [librarySort, setLibrarySort] = useState<LibrarySort>('name-asc')
  const [searchResults, setSearchResults] = useState<SearchResult[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [downloadStatus, setDownloadStatus] = useState('Arama yapıp indirilebilir sonuçları görebilirsin.')
  const [activeDownloadUrls, setActiveDownloadUrls] = useState<Record<string, boolean>>({})
  const [cookiesFromBrowser, setCookiesFromBrowser] = useState('')
  const [isUpdatingYtDlp, setIsUpdatingYtDlp] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolume] = useState(0.7)
  const [draggedQueueTrackId, setDraggedQueueTrackId] = useState<string | null>(null)
  const [queueDropTarget, setQueueDropTarget] = useState<QueueDropTarget | null>(null)
  const [isExporting, setIsExporting] = useState(false)
  const [exportMessage, setExportMessage] = useState('')
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [isDeletingTrack, setIsDeletingTrack] = useState(false)
  const [importMissing, setImportMissing] = useState<ExportedTrack[] | null>(null)
  const [showSearchPrompt, setShowSearchPrompt] = useState(false)
  const [importSummary, setImportSummary] = useState('')
  const [isDownloadingImport, setIsDownloadingImport] = useState(false)
  const [importProgress, setImportProgress] = useState<ImportProgress | null>(null)
  const [importError, setImportError] = useState('')
  const [currentTrackCoverUrl, setCurrentTrackCoverUrl] = useState<string | null>(null)
  const [firstLibraryCoverUrl, setFirstLibraryCoverUrl] = useState<string | null>(null)
  const [isCoverPreviewOpen, setIsCoverPreviewOpen] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const recordedAudioSourceRef = useRef<string | null>(null)
  const autoPlayRequestedRef = useRef(false)
  const pendingBlobUrlRef = useRef('')
  const repeatedTrackIdRef = useRef<string | null>(null)
  const likeSaveInFlightRef = useRef(false)
  const libraryFolderRef = useRef('')
  const signedInUserId = useRef(listeningHistory.user?.id)

  useEffect(() => {
    signedInUserId.current = listeningHistory.user?.id
  }, [listeningHistory.user?.id])

  const missingWithUrl = useMemo(
    () => (importMissing ?? []).filter((track) => Boolean(track.webpageUrl || track.youtubeId)),
    [importMissing],
  )
  const missingWithoutUrl = useMemo(
    () => (importMissing ?? []).filter((track) => !track.webpageUrl && !track.youtubeId),
    [importMissing],
  )

  const playableLibraryTracks = useMemo(() => libraryTracks.filter(isTrackPlayable), [libraryTracks])
  const visibleLibraryTracks = useMemo(() => {
    const query = librarySearchQuery.trim().toLowerCase()
    const filteredTracks = query
      ? libraryTracks.filter(({ title, fileName, filePath, artist, album }) =>
          [title, fileName, filePath, artist, album].join(' ').toLowerCase().includes(query),
        )
      : libraryTracks

    return [...filteredTracks].sort((left, right) => {
      if (librarySort === 'name-desc') {
        return compareText(right.title, left.title)
      }

      if (librarySort === 'date-desc') {
        return right.modifiedTimeMs - left.modifiedTimeMs
      }

      if (librarySort === 'date-asc') {
        return left.modifiedTimeMs - right.modifiedTimeMs
      }

      return compareText(left.title, right.title)
    })
  }, [librarySearchQuery, librarySort, libraryTracks])
  const playableVisibleLibraryTracks = useMemo(
    () => visibleLibraryTracks.filter(isTrackPlayable),
    [visibleLibraryTracks],
  )
  const currentTrackIndex = queue.findIndex((track) => track.id === currentTrackId)
  const currentTrack = currentTrackIndex >= 0 ? queue[currentTrackIndex] : null
  const currentTrackCredits = [currentTrack?.artist, currentTrack?.album].filter(Boolean).join(' · ')
  const likedPlaylist = playlists.find((playlist) =>
    playlist.name.trim().toLocaleLowerCase('tr-TR') === LIKED_PLAYLIST_NAME.toLocaleLowerCase('tr-TR'),
  )
  const isCurrentTrackLiked = Boolean(currentTrack && likedPlaylist?.tracks.some((track) =>
    playlistHasTrack(track, currentTrack),
  ))
  const progressPercent = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0

  useEffect(() => {
    repeatedTrackIdRef.current = null
  }, [currentTrackId, repeatMode])

  const syncSnapshot = (
    snapshot: LibrarySnapshot,
    options?: {
      preserveTrackId?: string | null
      keepPlayback?: boolean
      preserveQueue?: boolean
    },
  ) => {
    const previousTrackId = options?.preserveTrackId ?? currentTrackId ?? null
    const preservePlayback = options?.keepPlayback ?? false
    const shouldPreserveQueue =
      options?.preserveQueue ?? (queue.length > 0 && (isPlaying || currentTrackId !== null))
    const playableTracks = snapshot.tracks.filter(isTrackPlayable)

    if (libraryFolderRef.current !== snapshot.folderPath) {
      setPlaylists([])
      setLoadedPlaylistFolder('')
    }
    libraryFolderRef.current = snapshot.folderPath
    setLibraryFolder(snapshot.folderPath)
    setLibraryTracks(snapshot.tracks)
    void loadPlaylists(snapshot.folderPath)

    if (!shouldPreserveQueue) {
      const preservedTrack =
        playableTracks.find((track) => track.id === previousTrackId) ?? playableTracks[0] ?? null
      setQueue(playableTracks)
      setCurrentTrackId(preservedTrack?.id ?? null)
      setIsShuffled(false)
    }

    setErrorMessage('')

    if (!preservePlayback && !shouldPreserveQueue && !isPlaying && !currentTrackId) {
      setIsPlaying(false)
      setAudioSourceUrl('')
      setLoadedTrackPath('')
    }

    if (snapshot.tracks.length === 0) {
      setStatusMessage(`${formatFolderName(snapshot.folderPath)} içinde desteklenen müzik dosyası bulunamadı.`)
      return
    }

    if (playableTracks.length > 0) {
      const unsupportedSuffix =
        snapshot.tracks.length > playableTracks.length
          ? `, ${snapshot.tracks.length - playableTracks.length} parça bu kurulumda desteklenmiyor`
          : ''

      setStatusMessage(
        `${playableTracks.length} oynatılabilir parça bulundu${unsupportedSuffix}. ${formatFolderName(
          snapshot.folderPath,
        )} klasor hazir.`,
      )
      return
    }

    setStatusMessage(`${formatFolderName(snapshot.folderPath)} içinde oynatılabilen ses dosyası bulunamadı.`)
  }

  useEffect(() => {
    let isMounted = true
    if (!currentTrack) {
      setCurrentTrackCoverUrl(null)
      return
    }

    if (coverMemoryCache.has(currentTrack.filePath)) {
      setCurrentTrackCoverUrl(coverMemoryCache.get(currentTrack.filePath) ?? null)
    }

    const unsubscribe = subscribeTrackCover(currentTrack.filePath, (url) => {
      if (isMounted) {
        setCurrentTrackCoverUrl(url)
      }
    })

    return () => {
      isMounted = false
      unsubscribe()
    }
  }, [currentTrack])

  useEffect(() => {
    if (playableLibraryTracks.length === 0) {
      setFirstLibraryCoverUrl(null)
      return
    }

    let isMounted = true
    const candidate = playableLibraryTracks[0]
    if (candidate) {
      const unsubscribe = subscribeTrackCover(candidate.filePath, (url) => {
        if (isMounted && url) {
          setFirstLibraryCoverUrl(url)
        }
      })
      return () => {
        isMounted = false
        unsubscribe()
      }
    }
  }, [playableLibraryTracks])

  const bannerCoverUrl = currentTrackCoverUrl || firstLibraryCoverUrl

  useEffect(() => {
    if (!isCoverPreviewOpen) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsCoverPreviewOpen(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isCoverPreviewOpen])

  useEffect(() => {
    const savedCookiesBrowser = window.localStorage.getItem('melodify.cookiesFromBrowser')

    if (savedCookiesBrowser) {
      setCookiesFromBrowser(savedCookiesBrowser)
    }

    const loadInitialState = async () => {
      try {
        const [librarySnapshot, lastDownloadFolder] = await Promise.all([
          window.melodifyApi.loadLastLibrary(),
          window.melodifyApi.loadLastDownloadFolder(),
        ])

        if (librarySnapshot) {
          syncSnapshot(librarySnapshot)

          if (!lastDownloadFolder) {
            setDownloadFolderPath(librarySnapshot.folderPath)
          }
        }

        if (lastDownloadFolder) {
          setDownloadFolderPath(lastDownloadFolder)
        }
      } catch (error) {
        console.error(error)
        setErrorMessage('Başlangıç verileri yüklenemedi.')
      } finally {
        setIsLoading(false)
      }
    }

    void loadInitialState()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    window.localStorage.setItem('melodify.cookiesFromBrowser', cookiesFromBrowser)
  }, [cookiesFromBrowser])

  useEffect(() => {
    return window.melodifyApi.onImportProgress((progress) => {
      setImportProgress(progress)
    })
  }, [])

  useEffect(() => {
    const audio = audioRef.current

    if (audio) {
      audio.volume = volume
    }
  }, [volume, audioSourceUrl, currentTrack?.id])

  useEffect(() => {
    const audio = audioRef.current

    if (!audio || !currentTrack) {
      const blobUrl = pendingBlobUrlRef.current

      if (blobUrl) {
        URL.revokeObjectURL(blobUrl)
        pendingBlobUrlRef.current = ''
      }

      setAudioSourceUrl('')
      setLoadedTrackPath('')
      setCurrentTime(0)
      setDuration(0)
      return
    }

    if (loadedTrackPath === currentTrack.filePath && audioSourceUrl) {
      return
    }

    let isActive = true

    const loadAudioSource = async () => {
      try {
        const payload = await window.melodifyApi.loadTrackPayload(currentTrack.filePath)

        if (!payload) {
          throw new Error('Dosya okunamadı.')
        }

        const blobUrl = URL.createObjectURL(new Blob([payload.data], { type: payload.mimeType }))

        if (!isActive) {
          URL.revokeObjectURL(blobUrl)
          return
        }

        if (pendingBlobUrlRef.current) {
          URL.revokeObjectURL(pendingBlobUrlRef.current)
        }
        pendingBlobUrlRef.current = blobUrl

        setAudioSourceUrl(blobUrl)
        setLoadedTrackPath(currentTrack.filePath)
        setErrorMessage('')
      } catch (error) {
        setIsPlaying(false)
        const message = error instanceof Error ? error.message : 'Bilinmeyen hata'
        setErrorMessage(`Ses kaynağı yüklenemedi: ${message}`)
      }
    }

    void loadAudioSource()

    return () => {
      isActive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrack?.filePath])

  useEffect(() => {
    const audio = audioRef.current

    if (
      !audio ||
      !currentTrack ||
      !audioSourceUrl ||
      loadedTrackPath !== currentTrack.filePath ||
      !autoPlayRequestedRef.current
    ) {
      return
    }

    autoPlayRequestedRef.current = false

    const playLoadedSource = async () => {
      try {
        await audio.play()
        setIsPlaying(true)
        setErrorMessage('')
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Bilinmeyen hata'
        setIsPlaying(false)
        setErrorMessage(`Parça başlatılamadı: ${message}`)
      }
    }

    void playLoadedSource()
  }, [currentTrack, audioSourceUrl, loadedTrackPath])

  const openLibraryPicker = async () => {
    if (isAnalyzing || isDownloadingImport || isDeletingTrack || isRestoringPlaylists) return
    try {
      setIsLoading(true)
      setErrorMessage('')

      const result = await window.melodifyApi.pickLibrary()

      if (result.canceled) {
        setStatusMessage('Klasör seçimi iptal edildi.')
        return
      }

      syncSnapshot(result.snapshot, {
        preserveTrackId: currentTrackId,
        keepPlayback: true,
        preserveQueue: Boolean(isPlaying || (queue.length > 0 && currentTrackId !== null)),
      })
      setActiveTab('library')
    } catch (error) {
      console.error(error)
      setErrorMessage('Klasör seçilirken beklenmeyen bir hata oluştu.')
    } finally {
      setIsLoading(false)
    }
  }

  const chooseDownloadFolder = async () => {
    try {
      const result = await window.melodifyApi.pickDownloadFolder()

      if (result.canceled) {
        return
      }

      setDownloadFolderPath(result.folderPath)
      setDownloadStatus(`İndirme klasörü seçildi: ${result.folderPath}`)
      setSearchError('')
    } catch (error) {
      console.error(error)
      setSearchError('İndirme klasörü seçilemedi.')
    }
  }

  const startTrack = async (trackId: string, sourceTracks?: MusicTrack[], isRepeat = false) => {
    const selectedTrack =
      queue.find((track) => track.id === trackId) ??
      (sourceTracks ?? libraryTracks).find((track) => track.id === trackId)
    const audio = audioRef.current

    if (!selectedTrack) {
      return
    }

    if (!isRepeat) {
      repeatedTrackIdRef.current = null
    }

    if (!isTrackPlayable(selectedTrack)) {
      setCurrentTrackId(null)
      setIsPlaying(false)
      setStatusMessage('Seçilen dosya bu kurulumda desteklenmiyor.')
      setErrorMessage('Bu parça codec desteği nedeniyle oynatılamıyor. MP3, WAV, OGG veya OPUS deneyebilirsin.')
      return
    }

    if (sourceTracks) {
      const playable = sourceTracks.filter(isTrackPlayable)
      if (isShuffled) {
        const others = playable.filter((t) => t.id !== trackId)
        setQueue([selectedTrack, ...shuffleTracks(others)])
      } else {
        setQueue(playable)
      }
    }

    if (currentTrackId === trackId && audio && audioSourceUrl) {
      try {
        await audio.play()
        setIsPlaying(true)
        setErrorMessage('')
        return
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Bilinmeyen hata'
        setErrorMessage(`Parça başlatılamadı: ${message}`)
        return
      }
    }

    autoPlayRequestedRef.current = true
    setCurrentTrackId(trackId)
  }

  const showToast = (message: string) => {
    if (toastTimeoutRef.current) {
      clearTimeout(toastTimeoutRef.current)
    }
    setToastMessage(message)
    toastTimeoutRef.current = setTimeout(() => {
      setToastMessage(null)
    }, 3200)
  }

  const loadPlaylists = async (folder: string) => {
    if (!folder) return
    try {
      const result = await window.melodifyApi.loadPlaylists(folder)
      if (libraryFolderRef.current === folder) {
        setPlaylists(result)
        setLoadedPlaylistFolder(folder)
      }
    } catch (err) {
      console.error('Çalma listeleri yüklenirken hata:', err)
    }
  }

  const restorePlaylists = async () => {
    if (!libraryFolder || !listeningHistory.user || isRestoringPlaylists) return
    const folder = libraryFolder
    const userId = listeningHistory.user.id
    setIsRestoringPlaylists(true)
    try {
      const remote = await cloudPlaylists.fetchPlaylists()
      if (signedInUserId.current !== userId || libraryFolderRef.current !== folder) return
      const result = await window.melodifyApi.restoreCloudPlaylists(folder, remote)
      if (libraryFolderRef.current !== folder) return
      setPlaylists(result.playlists)
      setLoadedPlaylistFolder(folder)
      showToast(result.restored
        ? `${result.restored} çalma listesi geri yüklendi.`
        : 'Geri yüklenecek yeni çalma listesi bulunamadı.')
    } catch (error) {
      if (libraryFolderRef.current === folder) void loadPlaylists(folder)
      const code = (error as { code?: string } | null)?.code
      showToast(code === 'PGRST205' || code === '42P01'
        ? 'Supabase’te bulut çalma listeleri SQL şemasını çalıştır.'
        : 'Bulut çalma listeleri geri yüklenemedi.')
    } finally {
      setIsRestoringPlaylists(false)
    }
  }

  const toggleCurrentTrackLike = async () => {
    if (!currentTrack || !libraryFolder || likeSaveInFlightRef.current || isRestoringPlaylists) {
      return
    }

    const track = currentTrack
    const folder = libraryFolder
    likeSaveInFlightRef.current = true
    setIsSavingLike(true)

    try {
      const latestPlaylists = await window.melodifyApi.loadPlaylists(folder)
      const existing = latestPlaylists.find((playlist) =>
        playlist.name.trim().toLocaleLowerCase('tr-TR') === LIKED_PLAYLIST_NAME.toLocaleLowerCase('tr-TR'),
      )
      const alreadyLiked = existing?.tracks.some((item) => playlistHasTrack(item, track))
      const now = new Date().toISOString()
      const playlist: Playlist = existing ?? {
        id: `pl_${crypto.randomUUID()}`,
        name: LIKED_PLAYLIST_NAME,
        createdAt: now,
        updatedAt: now,
        tracks: [],
      }
      const saved = await window.melodifyApi.savePlaylist(folder, {
        ...playlist,
        updatedAt: now,
        tracks: alreadyLiked
          ? playlist.tracks.filter((item) => !playlistHasTrack(item, track))
          : [...playlist.tracks, {
              filePath: track.filePath,
              fileName: track.fileName,
              title: track.title,
              extension: track.extension,
              youtubeId: track.youtubeId,
              addedAt: now,
            }],
      })

      if (libraryFolderRef.current === folder) {
        setPlaylists((previous) => [saved, ...previous.filter((item) => item.id !== saved.id)])
        showToast(alreadyLiked
          ? `"${track.title}", Beğendiklerim listesinden çıkarıldı.`
          : `"${track.title}", Beğendiklerim listesine eklendi.`)
      }
    } catch (error) {
      console.error(error)
      showToast('Beğendiklerim listesi güncellenemedi.')
    } finally {
      likeSaveInFlightRef.current = false
      setIsSavingLike(false)
    }
  }

  const selectedPlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedPlaylistId) ?? null,
    [playlists, selectedPlaylistId],
  )

  const resolvedPlaylistTracks = useMemo(() => {
    return selectedPlaylist?.tracks.map((entry, index) => ({
      track: resolvePlaylistEntry(entry, resolvePlaylistTrack),
      index,
    })) ?? []
  }, [selectedPlaylist, resolvePlaylistTrack])

  const visiblePlaylistTracks = useMemo(() => {
    const q = playlistSearchQuery.trim().toLowerCase()
    if (!q) return resolvedPlaylistTracks
    return resolvedPlaylistTracks.filter(
      ({ track }) => track.title.toLowerCase().includes(q) || track.fileName.toLowerCase().includes(q),
    )
  }, [resolvedPlaylistTracks, playlistSearchQuery])
  const missingPlaylistTracks = useMemo(
    () => resolvedPlaylistTracks.filter(({ track }) => !track.filePath && track.youtubeId),
    [resolvedPlaylistTracks],
  )
  const playablePlaylistCount = useMemo(
    () => resolvedPlaylistTracks.filter(({ track }) => isTrackPlayable(track)).length,
    [resolvedPlaylistTracks],
  )

  const openCreatePlaylistModal = () => {
    if (!libraryFolder) {
      setErrorMessage('Çalma listesi oluşturmak için önce bir klasör seçmelisin.')
      return
    }
    setEditingPlaylist(null)
    setPlaylistNameInput(`Çalma Listem #${playlists.length + 1}`)
    setPlaylistDescInput('')
    setIsPlaylistModalOpen(true)
  }

  const openEditPlaylistModal = (playlist: Playlist) => {
    setEditingPlaylist(playlist)
    setPlaylistNameInput(playlist.name)
    setPlaylistDescInput(playlist.description || '')
    setIsPlaylistModalOpen(true)
  }

  const handleSavePlaylistModal = async (e: FormEvent) => {
    e.preventDefault()
    if (isRestoringPlaylists) return
    const name = playlistNameInput.trim()
    if (!name) return

    if (!libraryFolder) {
      setErrorMessage('Klasör seçilmedi.')
      return
    }

    try {
      if (editingPlaylist) {
        const updated: Playlist = {
          ...editingPlaylist,
          name,
          description: playlistDescInput.trim(),
        }
        const saved = await window.melodifyApi.savePlaylist(libraryFolder, updated)
        setPlaylists((prev) => prev.map((p) => (p.id === saved.id ? saved : p)))
        showToast(`"${saved.name}" güncellendi.`)
      } else {
        const newId = `pl_${crypto.randomUUID()}`
        const newPl: Playlist = {
          id: newId,
          name,
          description: playlistDescInput.trim(),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          tracks: [],
        }
        const saved = await window.melodifyApi.savePlaylist(libraryFolder, newPl)
        setPlaylists((prev) => [saved, ...prev])
        setSelectedPlaylistId(saved.id)
        setActiveTab('playlist-detail')
        showToast(`"${saved.name}" oluşturuldu. JSON dosyası kaydedildi.`)
      }
      setIsPlaylistModalOpen(false)
    } catch (err) {
      console.error(err)
      showToast('Çalma listesi kaydedilemedi.')
    }
  }

  const handleDeletePlaylist = async (playlist: Playlist) => {
    if (isRestoringPlaylists) return
    const folder = libraryFolder
    if (
      !window.confirm(
        `“${playlist.name}” çalma listesi silinsin mi?${listeningHistory.user ? '\nBulut kaydı da hesabından kaldırılacak.' : ''}`,
      )
    ) {
      return
    }

    try {
      const { success } = await window.melodifyApi.deletePlaylist(folder, playlist.id)
      if (!success) throw new Error('Çalma listesi silinemedi.')
      try {
        cloudPlaylists.remove(playlist.id)
        showToast(`“${playlist.name}” silindi.`)
      } catch {
        showToast('Liste silindi. Buluttan kaldırma isteği kaydedilemedi.')
      }
      if (libraryFolderRef.current !== folder) return
      setPlaylists((prev) => prev.filter((p) => p.id !== playlist.id))
      if (selectedPlaylistId === playlist.id) {
        setSelectedPlaylistId(null)
        setActiveTab('playlists')
      }
    } catch (err) {
      console.error(err)
      showToast('Çalma listesi silinemedi.')
    }
  }

  const handleAddTrackToPlaylist = async (track: MusicTrack, targetPlaylistId: string) => {
    if (isRestoringPlaylists) return
    const target = playlists.find((p) => p.id === targetPlaylistId)
    if (!target) return

    const alreadyExists = target.tracks.some((entry) => playlistHasTrack(entry, track))

    if (alreadyExists) {
      showToast(`"${track.title}" zaten "${target.name}" listesinde var.`)
      return
    }

    const updatedTracks = [
      ...target.tracks,
      {
        filePath: track.filePath,
        fileName: track.fileName,
        title: track.title,
        extension: track.extension,
        youtubeId: track.youtubeId,
        addedAt: new Date().toISOString(),
      },
    ]

    const updated: Playlist = {
      ...target,
      tracks: updatedTracks,
    }

    try {
      const saved = await window.melodifyApi.savePlaylist(libraryFolder, updated)
      setPlaylists((prev) => prev.map((p) => (p.id === saved.id ? saved : p)))
      showToast(`"${track.title}", "${target.name}" listesine eklendi.`)
    } catch (err) {
      console.error(err)
      showToast('Şarkı listeye eklenemedi.')
    }
  }

  const handleRemoveTrackFromPlaylist = async (playlistId: string, trackIndex: number) => {
    if (isRestoringPlaylists) return
    const target = playlists.find((p) => p.id === playlistId)
    if (!target) return

    const removedTrackTitle = target.tracks[trackIndex]?.title
    const updatedTracks = target.tracks.filter((_, idx) => idx !== trackIndex)
    const updated: Playlist = {
      ...target,
      tracks: updatedTracks,
    }

    try {
      const saved = await window.melodifyApi.savePlaylist(libraryFolder, updated)
      setPlaylists((prev) => prev.map((p) => (p.id === saved.id ? saved : p)))
      showToast(`"${removedTrackTitle}" listeden çıkarıldı.`)
    } catch (err) {
      console.error(err)
      showToast('Şarkı listeden çıkarılamadı.')
    }
  }

  const handleReorderPlaylistTracks = async (playlistId: string, fromIndex: number, toIndex: number) => {
    if (isRestoringPlaylists) return
    const target = playlists.find((p) => p.id === playlistId)
    if (!target || fromIndex === toIndex) return

    const updatedTracks = moveItem(target.tracks, fromIndex, toIndex)
    const updated: Playlist = {
      ...target,
      tracks: updatedTracks,
    }

    try {
      const saved = await window.melodifyApi.savePlaylist(libraryFolder, updated)
      setPlaylists((prev) => prev.map((p) => (p.id === saved.id ? saved : p)))
    } catch (err) {
      console.error(err)
    }
  }

  const playPlaylist = (playlist: Playlist, startIndex = 0, shuffle = false) => {
    const positions = playlist.tracks
      .map((entry, index) => ({ index, track: resolvePlaylistEntry(entry, resolvePlaylistTrack) }))
      .filter(({ track }) => isTrackPlayable(track))

    if (positions.length === 0) {
      showToast('Bu listede oynatılabilecek parça bulunamadı.')
      return
    }

    const tracks = positions.map(({ track }) => track)
    const nextQueue = shuffle ? shuffleTracks(tracks) : tracks
    const target = shuffle ? nextQueue[0] : positions.find(({ index }) => index >= startIndex)?.track ?? tracks[0]
    setQueue(nextQueue)
    setIsShuffled(shuffle)
    if (currentTrackId === target.id) {
      void startTrack(target.id)
    } else {
      repeatedTrackIdRef.current = null
      autoPlayRequestedRef.current = true
      setCurrentTrackId(target.id)
    }
  }

  const restartCurrentTrack = (isRepeat = false) => {
    const audio = audioRef.current

    if (!audio || !currentTrack) {
      return
    }

    audio.currentTime = 0
    setCurrentTime(0)
    void startTrack(currentTrack.id, undefined, isRepeat)
  }

  const goToPreviousTrack = () => {
    const audio = audioRef.current

    if (!currentTrack || queue.length === 0) {
      return
    }

    repeatedTrackIdRef.current = null

    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0
      setCurrentTime(0)
      return
    }

    if (queue.length === 1) {
      restartCurrentTrack()
      return
    }

    const previousIndex = currentTrackIndex <= 0 ? queue.length - 1 : currentTrackIndex - 1
    autoPlayRequestedRef.current = true
    setCurrentTrackId(queue[previousIndex]?.id ?? null)
  }

  const goToNextTrack = () => {
    if (!currentTrack || queue.length === 0) {
      return
    }

    repeatedTrackIdRef.current = null

    if (queue.length === 1) {
      restartCurrentTrack()
      return
    }

    const nextIndex = currentTrackIndex >= queue.length - 1 ? 0 : currentTrackIndex + 1
    autoPlayRequestedRef.current = true
    setCurrentTrackId(queue[nextIndex]?.id ?? null)
  }

  const handleTrackEnded = () => {
    recordedAudioSourceRef.current = null

    if (!currentTrack) {
      return
    }

    if (repeatMode === 'one') {
      restartCurrentTrack(true)
      return
    }

    if (repeatMode === 'once' && repeatedTrackIdRef.current !== currentTrack.id) {
      repeatedTrackIdRef.current = currentTrack.id
      restartCurrentTrack(true)
      return
    }

    if (currentTrackIndex < queue.length - 1) {
      goToNextTrack()
      return
    }

    autoPlayRequestedRef.current = false
    setIsPlaying(false)
  }

  const togglePlayPause = async () => {
    const audio = audioRef.current

    if (!audio || !currentTrack) {
      return
    }

    if (audio.paused) {
      if (audio.ended) {
        repeatedTrackIdRef.current = null
      }
      try {
        await audio.play()
        setIsPlaying(true)
        setErrorMessage('')
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Bilinmeyen hata'
        setErrorMessage(`Parça başlatılamadı: ${message}`)
      }
      return
    }

    audio.pause()
    setIsPlaying(false)
  }

  const toggleShuffle = () => {
    if (playableLibraryTracks.length < 2) {
      setStatusMessage('Karışık çalma için en az iki oynatılabilir parça gerekli.')
      return
    }

    if (isShuffled) {
      setQueue(playableLibraryTracks)
      setIsShuffled(false)
      setCurrentTrackId((activeTrackId) => activeTrackId ?? playableLibraryTracks[0]?.id ?? null)
      setStatusMessage('Çalma sırası kitaplık düzenine geri döndü.')
      return
    }

    setQueue((previousQueue) => {
      if (previousQueue.length < 2) {
        return previousQueue
      }

      const activeTrack = previousQueue.find((track) => track.id === currentTrackId)
      const remainingTracks = previousQueue.filter((track) => track.id !== currentTrackId)
      const shuffledTracks = shuffleTracks(remainingTracks)

      return activeTrack ? [activeTrack, ...shuffledTracks] : shuffleTracks(previousQueue)
    })
    setCurrentTrackId((activeTrackId) => activeTrackId ?? playableLibraryTracks[0]?.id ?? null)
    setIsShuffled(true)
    setStatusMessage('Karışık çalma etkin.')
  }

  const runSearch = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault()
    const query = searchQuery.trim()

    if (!query) {
      setSearchError('Aramak için bir şarkı adı yaz.')
      setActiveTab('search')
      return
    }

    try {
      setActiveTab('search')
      setIsSearching(true)
      setSearchError('')
      setSearchResults([])
      setDownloadStatus('Arama yapılıyor...')

      const results = await window.melodifyApi.searchTracks({
        query,
        limit: 10,
      })

      setSearchResults(results)
      setDownloadStatus(
        results.length > 0 ? `${results.length} sonuç bulundu. İstediğini indirebilirsin.` : 'Sonuç bulunamadı.',
      )
    } catch (error) {
      console.error(error)
      const message = error instanceof Error ? error.message : 'Bilinmeyen hata'
      setSearchError(`Arama başarısız: ${message}`)
      setDownloadStatus('Arama tamamlanamad.')
    } finally {
      setIsSearching(false)
    }
  }

  const handleDownload = async (result: SearchResult) => {
    if (!downloadFolderPath) {
      setSearchError('Önce indirme klasörü seç.')
      return
    }

    try {
      setSearchError('')
      setDownloadStatus(`${result.title} indiriliyor...`)
      setActiveDownloadUrls((current) => ({ ...current, [result.webpageUrl]: true }))

      const outcome: DownloadResult = await window.melodifyApi.downloadTrack({
        webpageUrl: result.webpageUrl,
        downloadFolderPath,
        cookiesFromBrowser: cookiesFromBrowser || null,
      })

      setDownloadStatus(`İndirme tamamlandı: ${outcome.fileName}`)

      if (libraryFolder && normalizeComparablePath(downloadFolderPath) === normalizeComparablePath(libraryFolder)) {
        const refreshed = await window.melodifyApi.loadLastLibrary()

        if (refreshed) {
          syncSnapshot(refreshed, {
            preserveTrackId: currentTrackId,
            keepPlayback: true,
            preserveQueue: true,
          })
          const downloadedTrack = refreshed.tracks.find((track) => track.filePath === outcome.outputPath)
          if (downloadedTrack?.youtubeId) {
            try {
              cloudLibrary.readd(downloadedTrack.youtubeId, downloadedTrack.title)
            } catch {
              showToast('Parça indirildi. Buluta ekleme isteği kaydedilemedi.')
            }
          }
        }
      }
    } catch (error) {
      console.error(error)
      const message = error instanceof Error ? error.message : 'Bilinmeyen hata'
      setSearchError(formatDownloadErrorMessage(message))
      setDownloadStatus('İndirme tamamlanamadı.')
    } finally {
      setActiveDownloadUrls((current) => {
        const next = { ...current }
        delete next[result.webpageUrl]
        return next
      })
    }
  }

  const handleExportLibrary = async () => {
    try {
      setIsExporting(true)
      setExportMessage('')
      setErrorMessage('')

      const result = await window.melodifyApi.exportLibrary()

      if (result.canceled) {
        setExportMessage('Dışa aktarma iptal edildi.')
        return
      }

      setExportMessage(`${result.trackCount} parça başarıyla dışa aktarıldı.`)
    } catch (error) {
      console.error(error)
      const message = error instanceof Error ? error.message : 'Bilinmeyen hata'
      setExportMessage(`Dışa aktarma başarısız: ${message}`)
    } finally {
      setIsExporting(false)
    }
  }

  const handleImportAnalyze = async () => {
    try {
      setIsAnalyzing(true)
      setImportError('')
      setImportSummary('')
      setImportMissing(null)
      setShowSearchPrompt(false)
      setImportProgress(null)
      setExportMessage('')

      const analysis = await window.melodifyApi.importAnalyze()

      if (analysis.canceled) {
        setImportSummary('İçe aktarma iptal edildi.')
        return
      }

      if (analysis.missing.length === 0) {
        setImportSummary(`Tüm ${analysis.total} parça zaten kütüphanede mevcut. Eksik yok!`)
        return
      }

      setImportMissing(analysis.missing)
      setImportSummary(
        `${analysis.total} parçadan ${analysis.found} tanesi mevcut, ${analysis.missing.length} tanesi eksik.`,
      )
    } catch (error) {
      console.error(error)
      const message = error instanceof Error ? error.message : 'Bilinmeyen hata'
      setImportError(`İçe aktarma analizi başarısız: ${message}`)
    } finally {
      setIsAnalyzing(false)
    }
  }

  const startImportDownload = async (
    tracksToDownload: ExportedTrack[],
    allowSearchForMissingUrl: boolean,
  ) => {
    setShowSearchPrompt(false)

    if (!tracksToDownload || tracksToDownload.length === 0) {
      return
    }

    try {
      setIsDownloadingImport(true)
      setImportError('')
      setImportProgress(null)

      const result = await window.melodifyApi.importDownloadMissing(
        tracksToDownload,
        cookiesFromBrowser || null,
        allowSearchForMissingUrl,
      )

      const parts: string[] = []

      if (result.downloaded > 0) {
        parts.push(`${result.downloaded} parça başarıyla indirildi`)
      }

      if (result.failed > 0) {
        parts.push(`${result.failed} parça indirilemedi`)
      }

      setImportSummary(parts.join(', ') + '.')
      setImportMissing(null)
      setImportProgress(null)

      if (result.errors.length > 0) {
        setImportError(result.errors.join('\n'))
      }

      // Refresh library
      const refreshed = await window.melodifyApi.loadLastLibrary()

      if (refreshed) {
        syncSnapshot(refreshed, {
          preserveTrackId: currentTrackId,
          keepPlayback: true,
          preserveQueue: true,
        })
      }
    } catch (error) {
      console.error(error)
      const message = error instanceof Error ? error.message : 'Bilinmeyen hata'
      setImportError(`İçe aktarma başarısız: ${message}`)
    } finally {
      setIsDownloadingImport(false)
    }
  }

  const handleImportDownloadClick = () => {
    if (!importMissing || importMissing.length === 0) {
      return
    }

    // Önce URL'e sahip olup olmadığına bakılır
    const withoutUrl = importMissing.filter((t) => !t.webpageUrl && !t.youtubeId)

    if (withoutUrl.length > 0) {
      // URL'si bulunmayan parçalar varsa sadece bunlar için kullanıcıya teklif göster
      setShowSearchPrompt(true)
    } else {
      // Tüm parçaların URL'si mevcutsa teklif sormadan doğrudan indir
      void startImportDownload(importMissing, false)
    }
  }

  const dismissImport = () => {
    setImportMissing(null)
    setShowSearchPrompt(false)
    setImportSummary('')
    setImportError('')
    setImportProgress(null)
    setExportMessage('')
  }

  const downloadMissingPlaylistTracks = () => {
    const missing = new Map<string, ExportedTrack>()
    for (const { track } of missingPlaylistTracks) {
      const id = track.youtubeId
      if (!id || missing.has(id)) continue
      missing.set(id, {
        title: track.title,
        fileName: track.fileName,
        extension: 'mp3',
        youtubeId: id,
        webpageUrl: `https://www.youtube.com/watch?v=${id}`,
      })
    }
    dismissImport()
    setActiveTab('library')
    void startImportDownload([...missing.values()], false)
  }

  const refreshCloudLibrary = async () => {
    try {
      setIsAnalyzing(true)
      setImportError('')
      const refreshed = await window.melodifyApi.loadLastLibrary()
      if (refreshed && refreshed.folderPath === libraryFolderRef.current) {
        syncSnapshot(refreshed, { keepPlayback: true, preserveQueue: true })
      }
      cloudLibrary.refresh()
    } catch {
      setImportError('Kitaplık yenilenemedi.')
    } finally {
      setIsAnalyzing(false)
    }
  }

  const restoreCloudLibrary = async () => {
    if (!libraryFolder || !listeningHistory.user) return
    const expectedUserId = listeningHistory.user.id
    dismissImport()
    setIsAnalyzing(true)
    try {
      const [remote, refreshed] = await Promise.all([
        cloudLibrary.loadRestorable(),
        window.melodifyApi.loadLastLibrary(),
      ])
      if (signedInUserId.current !== expectedUserId || libraryFolderRef.current !== libraryFolder) return
      if (refreshed?.folderPath !== libraryFolder) {
        setImportError('İndirme için erişilebilir bir kitaplık klasörü seç.')
        return
      }

      const existingIds = new Set(refreshed.tracks.map((track) => track.youtubeId))
      const missing = remote.filter(({ video_id }) => !existingIds.has(video_id))
        .map(({ video_id, title }): ExportedTrack => ({
          title,
          fileName: `${title}.mp3`,
          extension: 'mp3',
          youtubeId: video_id,
          webpageUrl: `https://www.youtube.com/watch?v=${video_id}`,
        }))
      if (missing.length) {
        await startImportDownload(missing, false)
      } else {
        syncSnapshot(refreshed, { keepPlayback: true, preserveQueue: true })
        setImportSummary('Bulut kitaplığındaki tüm parçalar bu klasörde mevcut.')
      }
    } catch {
      setImportError('Bulut kitaplığı indirilemedi. Bağlantını kontrol edip tekrar dene.')
    } finally {
      setIsAnalyzing(false)
    }
  }

  const removeCloudTrack = (videoId: string, title: string) => {
    if (!window.confirm(`“${title}” bulut kitaplığından kaldırılsın mı?`)) return
    try {
      cloudLibrary.remove(videoId)
    } catch {
      setImportError('Buluttan kaldırma isteği kaydedilemedi.')
    }
  }

  const deleteLibraryTrack = async (track: MusicTrack) => {
    if (isDeletingTrack) return
    setIsDeletingTrack(true)
    setImportError('')
    try {
      const result = await window.melodifyApi.trashLibraryTrack(track.filePath, Boolean(listeningHistory.user))
      if (result.canceled) return

      setQueue((current) => current.filter(({ id }) => id !== track.id))
      setCurrentTrackId((current) => current === track.id ? null : current)
      if (result.snapshot.folderPath === libraryFolderRef.current) {
        syncSnapshot(result.snapshot, { keepPlayback: true, preserveQueue: true })
      }
      if (result.removedVideoId) {
        try {
          cloudLibrary.remove(result.removedVideoId)
        } catch {
          setImportError('Parça çöp kutusuna taşındı. Buluttan kaldırma isteği kaydedilemedi.')
        }
      }
      showToast(`“${track.title}” çöp kutusuna taşındı.`)
    } catch (error) {
      setImportError(error instanceof Error ? error.message : 'Parça çöp kutusuna taşınamadı.')
    } finally {
      setIsDeletingTrack(false)
    }
  }

  const updateYtDlp = async () => {
    try {
      setIsUpdatingYtDlp(true)
      setSearchError('')
      setDownloadStatus('yt-dlp güncellemesi kontrol ediliyor...')

      const result = await window.melodifyApi.updateYtDlp()
      const versionMessage = result.updated
        ? `yt-dlp güncellendi: ${result.previousVersion} -> ${result.currentVersion}`
        : `yt-dlp zaten güncel: ${result.currentVersion}`

      setDownloadStatus(result.output ? `${versionMessage}\n${result.output}` : versionMessage)
    } catch (error) {
      console.error(error)
      const message = error instanceof Error ? error.message : 'Bilinmeyen hata'
      setSearchError(`yt-dlp güncellenemedi: ${message}`)
      setDownloadStatus('yt-dlp güncellemesi tamamlanamadı.')
    } finally {
      setIsUpdatingYtDlp(false)
    }
  }

  const seekToPercent = (percent: number) => {
    const audio = audioRef.current

    if (!audio || !duration) {
      return
    }

    audio.currentTime = (duration * percent) / 100
    setCurrentTime(audio.currentTime)
  }

  const getQueueDropTarget = (event: DragEvent<HTMLButtonElement>, targetTrackId: string): QueueDropTarget | null => {
    const fromIndex = queue.findIndex((track) => track.id === draggedQueueTrackId)
    const targetIndex = queue.findIndex((track) => track.id === targetTrackId)
    if (fromIndex < 0 || targetIndex < 0) {
      return null
    }

    const bounds = event.currentTarget.getBoundingClientRect()
    const position = event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after'
    const insertionIndex = targetIndex + (position === 'after' ? 1 : 0)
    if (insertionIndex === fromIndex || insertionIndex === fromIndex + 1) {
      return null
    }

    return { trackId: targetTrackId, position }
  }

  const clearQueueDrag = () => {
    setDraggedQueueTrackId(null)
    setQueueDropTarget(null)
  }

  const moveQueueTrack = (target: QueueDropTarget | null) => {
    if (!draggedQueueTrackId || !target) {
      return
    }

    setQueue((currentQueue) => {
      const fromIndex = currentQueue.findIndex((track) => track.id === draggedQueueTrackId)
      const targetIndex = currentQueue.findIndex((track) => track.id === target.trackId)
      if (fromIndex < 0 || targetIndex < 0) {
        return currentQueue
      }

      const insertionIndex = targetIndex + (target.position === 'after' ? 1 : 0)
      const toIndex = insertionIndex > fromIndex ? insertionIndex - 1 : insertionIndex
      return moveItem(currentQueue, fromIndex, toIndex)
    })
  }

  useEffect(() => {
    window.melodifyApi.setMediaControlState({
      hasTrack: Boolean(currentTrack),
      isPlaying,
      title: currentTrack?.title,
    })
  }, [currentTrack, isPlaying])

  useEffect(() => {
    const handleMediaCommand = (command: MediaCommand) => {
      if (command === 'play-pause') {
        void togglePlayPause()
        return
      }

      if (command === 'previous') {
        goToPreviousTrack()
        return
      }

      goToNextTrack()
    }

    return window.melodifyApi.onMediaCommand(handleMediaCommand)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrack, queue, audioSourceUrl, loadedTrackPath])

  useEffect(() => {
    if (!('mediaSession' in navigator)) {
      return
    }

    navigator.mediaSession.metadata = currentTrack
      ? new MediaMetadata({
          title: currentTrack.title,
          artist: currentTrack.artist ?? 'Melodify',
          album: currentTrack.album ?? (libraryFolder ? formatFolderName(libraryFolder) : 'Yerel Müzikler'),
          artwork: currentTrackCoverUrl
            ? [
                {
                  src: currentTrackCoverUrl,
                  sizes: '512x512',
                  type: currentTrackCoverUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg',
                },
              ]
            : [],
        })
      : null
    navigator.mediaSession.playbackState = currentTrack ? (isPlaying ? 'playing' : 'paused') : 'none'

    const setActionHandler = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null,
    ) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler)
      } catch {
        // Some platforms expose Media Session partially.
      }
    }

    setActionHandler('play', () => {
      if (!isPlaying) {
        void togglePlayPause()
      }
    })
    setActionHandler('pause', () => {
      if (isPlaying) {
        void togglePlayPause()
      }
    })
    setActionHandler('previoustrack', goToPreviousTrack)
    setActionHandler('nexttrack', goToNextTrack)
    setActionHandler('seekto', (details) => {
      if (typeof details.seekTime === 'number' && audioRef.current) {
        audioRef.current.currentTime = details.seekTime
        setCurrentTime(details.seekTime)
      }
    })

    if (currentTrack && 'setPositionState' in navigator.mediaSession && duration > 0) {
      try {
        navigator.mediaSession.setPositionState({
          duration,
          playbackRate: 1,
          position: Math.min(currentTime, duration),
        })
      } catch {
        // Ignore invalid transient position values while audio metadata loads.
      }
    }

    return () => {
      setActionHandler('play', null)
      setActionHandler('pause', null)
      setActionHandler('previoustrack', null)
      setActionHandler('nexttrack', null)
      setActionHandler('seekto', null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrack, currentTime, duration, isPlaying, libraryFolder, currentTrackCoverUrl])

  const renderTrackList = (compact = false) => {
    if (isLoading) {
      return <div className="spotify-empty">Kitaplık yükleniyor...</div>
    }

    if (libraryTracks.length === 0) {
      return (
        <div className="spotify-empty">
          <strong>{libraryFolder ? 'Bu klasörde müzik bulunamadı' : 'Henüz bir klasör seçilmedi'}</strong>
          <span>{libraryFolder ? 'Bu klasöre müzik ekleyebilir veya başka bir klasör seçebilirsin.' : 'Yerel müziklerini görmek için kitaplığını bağla.'}</span>
          <button type="button" className="spotify-primary" onClick={openLibraryPicker}
            disabled={isAnalyzing || isDownloadingImport || isDeletingTrack || isRestoringPlaylists}>
            Klasör seç
          </button>
        </div>
      )
    }

    return (
      <div className={compact ? 'track-table compact' : 'track-table'}>
        {visibleLibraryTracks.length === 0 ? (
          <div className="spotify-empty">Bu arama ve sıralama için sonuç yok.</div>
        ) : visibleLibraryTracks.map((track, index) => {
          const playable = isTrackPlayable(track)
          const active = track.id === currentTrack?.id

          return (
            <div
              key={track.id}
              className={`track-row${active ? ' active' : ''}${playable ? '' : ' disabled'}`}
              onClick={() => playable && startTrack(track.id, visibleLibraryTracks)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  if (e.target === e.currentTarget) {
                    e.preventDefault()
                    if (playable) startTrack(track.id, visibleLibraryTracks)
                  }
                }
              }}
            >
              <span className="track-number">{String(index + 1).padStart(2, '0')}</span>
              <TrackRowCover track={track} active={active} isPlaying={isPlaying} />
              <span className="track-copy">
                <strong>{track.title}</strong>
                <small>{track.fileName}</small>
              </span>
              <span className="track-format">{track.extension.toUpperCase()}</span>
              <div className="library-track-actions">
                <button
                  type="button"
                  className="track-action-btn"
                  title="Çalma listesine ekle"
                  onClick={(e) => {
                    e.stopPropagation()
                    setTrackToAddToPlaylist(track)
                  }}
                >
                  <Icon name="plus" />
                </button>
                <button
                  type="button"
                  className="track-remove-btn"
                  title="Parçayı sil"
                  aria-label={`${track.title} parçasını sil`}
                  disabled={isDeletingTrack || isDownloadingImport}
                  onClick={(e) => {
                    e.stopPropagation()
                    void deleteLibraryTrack(track)
                  }}
                >
                  <Icon name="trash" />
                </button>
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div className={`studio-shell${isPlaying ? ' is-playing' : ''}`}>
      <AmbientBackdrop />
      <main className="studio-body">
        <aside className="sidebar">
          <button type="button" className="brand-button" onClick={() => setActiveTab('library')}>
            <span className="brand-mark" aria-hidden="true">
              <i /><i /><i /><i />
            </span>
            <span>Melodify</span>
          </button>
          <p className="brand-caption">Kendi ritminde.</p>

          <nav className="sidebar-nav" aria-label="Ana navigasyon">
            <button
              type="button"
              className={activeTab === 'library' ? 'active' : ''}
              onClick={() => setActiveTab('library')}
            >
              <span>
                <Icon name="list" />
              </span>
              Kitaplık
            </button>
            <button
              type="button"
              className={activeTab === 'playlists' || activeTab === 'playlist-detail' ? 'active' : ''}
              onClick={() => setActiveTab('playlists')}
            >
              <span>
                <Icon name="music" />
              </span>
              Çalma Listeleri
            </button>
            <button
              type="button"
              className={activeTab === 'queue' ? 'active' : ''}
              onClick={() => setActiveTab('queue')}
            >
              <span>
                <Icon name="queue" />
              </span>
              Çalma Sırası
            </button>
            <button
              type="button"
              className={activeTab === 'search' ? 'active' : ''}
              onClick={() => setActiveTab('search')}
            >
              <span>
                <Icon name="download" />
              </span>
              Ara & İndir
            </button>
            <button
              type="button"
              className={activeTab === 'history' ? 'active' : ''}
              onClick={() => setActiveTab('history')}
            >
              <span><Icon name="music" /></span>
              Dinleme geçmişi
            </button>
          </nav>

          <div className="sidebar-playlists-section">
            <div className="sidebar-playlists-head">
              <span className="sidebar-section-title">SENİN SEÇİMLERİN</span>
              <button
                type="button"
                className="sidebar-add-playlist-btn"
                onClick={openCreatePlaylistModal}
                title="Yeni çalma listesi oluştur"
                disabled={!libraryFolder}
              >
                <Icon name="plus" />
              </button>
            </div>
            <div className="playlist-list">
              {playlists.length === 0 ? (
                <div className="sidebar-playlist-empty">
                  {libraryFolder ? (
                    <button type="button" className="create-first-playlist-link" onClick={openCreatePlaylistModal}>
                      + İlk listeni oluştur
                    </button>
                  ) : (
                    'Klasör seçilmedi'
                  )}
                </div>
              ) : (
                playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    className={`playlist-sidebar-item${
                      activeTab === 'playlist-detail' && selectedPlaylistId === pl.id ? ' active' : ''
                    }`}
                    onClick={() => {
                      setSelectedPlaylistId(pl.id)
                      setActiveTab('playlist-detail')
                    }}
                    title={pl.name}
                  >
                    <span className="playlist-sidebar-icon">
                      <Icon name="list" />
                    </span>
                    <span className="playlist-sidebar-name">{pl.name}</span>
                    <span className="playlist-sidebar-count">{pl.tracks.length}</span>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="sidebar-status">
            <span className="archive-label"><span /> YEREL ARŞİVİN</span>
            <strong title={libraryFolder}>{libraryFolder ? formatFolderName(libraryFolder) : 'Müziğine bir yer aç.'}</strong>
            <p>{libraryTracks.length} parça <span>·</span> {playlists.length} çalma listesi</p>
            <span className="archive-note">Sen seç. Melodify eşlik etsin.</span>
          </div>
        </aside>

        <section className="content-area">
          <header className="workspace-header">
            <div className="workspace-breadcrumb">
              <span>Dinleme alanın</span><span aria-hidden="true">/</span>
              <strong>{activeTab === 'library' ? 'Kitaplık' : activeTab === 'queue' ? 'Çalma sırası' : activeTab === 'search' ? 'Ara & indir' : activeTab === 'history' ? 'Dinleme geçmişi' : 'Çalma listeleri'}</strong>
            </div>
            <div className="workspace-actions">
              <AppearanceControls />
              <button type="button" className="workspace-folder" onClick={openLibraryPicker}
                disabled={isAnalyzing || isDownloadingImport || isDeletingTrack || isRestoringPlaylists}>
                <Icon name="folder" /> {libraryFolder ? 'Kitaplığı değiştir' : 'Kitaplık bağla'}
              </button>
            </div>
          </header>
          {activeTab === 'history' && <ListeningHistoryPage model={listeningHistory} />}
          {activeTab === 'library' && (
            <section className="library-page">
              <SpotlightCard className="library-banner listening-banner">
                <GrainField />
                <div className="hero-copy">
                  <p className="eyebrow"><span className="little-star" aria-hidden="true">✳</span> MÜZİKLE KENDİNE DÖN</p>
                  <h1>Dünyayı kıs.<br /><GradientText>Müziği aç.</GradientText></h1>
                  <p className="hero-description">Sevdiğin sesler, biriktirdiğin anlar.<br />Burası senin kişisel müzik alanın.</p>
                  {errorMessage && <div className="inline-error">{errorMessage}</div>}
                  <div className="banner-actions">
                    <button
                      type="button"
                      className="hero-play"
                      onClick={() =>
                        playableVisibleLibraryTracks[0] &&
                        startTrack(playableVisibleLibraryTracks[0].id, visibleLibraryTracks)
                      }
                      disabled={playableVisibleLibraryTracks.length === 0}
                    >
                      <Icon name="play" /> Dinlemeye başla
                    </button>
                    <button type="button" onClick={toggleShuffle} disabled={playableLibraryTracks.length < 2}>
                      <Icon name="shuffle" />
                      {isShuffled ? 'Karışığı kapat' : 'Karışık çal'}
                    </button>
                  </div>
                </div>
                <div className="hero-art">
                  <div className="record-disc" aria-hidden="true"><span>m.</span></div>
                  <button
                    type="button"
                    className={`large-cover record-sleeve${bannerCoverUrl ? ' has-image' : ''}`}
                    onClick={() => setIsCoverPreviewOpen(true)}
                    disabled={!bannerCoverUrl}
                    aria-label="Albüm kapağını büyüt"
                  >
                    {bannerCoverUrl ? (
                      <img src={bannerCoverUrl} alt="" className="large-cover-image" />
                    ) : (
                      <span className="sleeve-art"><span className="sleeve-wordmark">m.</span><span className="sleeve-caption">SESİNİN PEŞİNDEN.</span><span className="sleeve-orbit" /></span>
                    )}
                  </button>
                  <span className="record-caption">HER PARÇADA BAŞKA BİR HİKÂYE.</span>
                </div>
              </SpotlightCard>

              <div className="collection-heading">
                <div>
                  <p className="eyebrow">{libraryFolder ? formatFolderName(libraryFolder) : 'SANA AİT BİR KOLEKSİYON'}</p>
                  <h2>Tüm parçalar <span>{libraryTracks.length}</span></h2>
                </div>
                <div className="collection-actions">
                  <button type="button" onClick={handleExportLibrary} disabled={isExporting || libraryTracks.length === 0}>
                    <Icon name="upload" /> {isExporting ? 'Aktarılıyor...' : 'Dışa aktar'}
                  </button>
                  <button type="button" onClick={handleImportAnalyze} disabled={isAnalyzing || isDownloadingImport || !libraryFolder}>
                    <Icon name="download" /> {isAnalyzing ? 'Analiz ediliyor...' : 'İçe aktar'}
                  </button>
                </div>
              </div>

              {listeningHistory.cloudConfigured && (
                <CloudLibraryPanel
                  model={cloudLibrary}
                  isSignedIn={Boolean(listeningHistory.user)}
                  hasFolder={Boolean(libraryFolder)}
                  busy={isLoading || isAnalyzing || isDownloadingImport || isDeletingTrack}
                  onSignIn={() => setActiveTab('history')}
                  onRefresh={refreshCloudLibrary}
                  onRestore={restoreCloudLibrary}
                  onRemove={removeCloudTrack}
                />
              )}

              {(exportMessage || importSummary || importError || importProgress) && (
                <div className="import-export-status">
                  {exportMessage && (
                    <div className="transfer-message success">
                      <span>{exportMessage}</span>
                      <button type="button" onClick={dismissImport}>✕</button>
                    </div>
                  )}

                  {importSummary && (
                    <div className="transfer-message info">
                      <span>{importSummary}</span>
                      {!isDownloadingImport && (
                        <button type="button" onClick={dismissImport}>✕</button>
                      )}
                    </div>
                  )}

                  {importMissing && importMissing.length > 0 && !isDownloadingImport && (
                    <div className="import-actions">
                      <div className="missing-header">
                        <span className="missing-count">
                          {importMissing.length} eksik parça bulundu
                        </span>
                        {missingWithoutUrl.length > 0 && (
                          <span className="missing-warning-tag">
                            ⚠️ {missingWithoutUrl.length} parçanın URL bağlantısı yok
                          </span>
                        )}
                      </div>

                      <div className="missing-list">
                        {importMissing.slice(0, 10).map((track, index) => {
                          const hasUrl = Boolean(track.webpageUrl || track.youtubeId)
                          return (
                            <span
                              key={`${track.fileName}-${index}`}
                              className={`missing-track ${hasUrl ? 'has-url' : 'no-url'}`}
                              title={hasUrl ? 'İndirme URL bağlantısı hazır' : 'Doğrudan URL yok (ad araması yapılabilir)'}
                            >
                              <span className="track-status-dot" />
                              <span className="track-title-text">{track.title}</span>
                              <span className="track-pill">{hasUrl ? 'URL Hazır' : 'URL Yok'}</span>
                            </span>
                          )
                        })}
                        {importMissing.length > 10 && (
                          <span className="missing-track more-count">
                            ...ve {importMissing.length - 10} parça daha
                          </span>
                        )}
                      </div>

                      {showSearchPrompt ? (
                        <div className="search-proposal-card">
                          <div className="proposal-title">
                            <Icon name="search" />
                            <strong>URL'si Bulunmayan Parçalar İçin İndirme Teklifi</strong>
                          </div>
                          <p className="proposal-description">
                            Aşağıdaki <strong>{missingWithoutUrl.length}</strong> parçanın doğrudan YouTube URL bağlantısı bulunmuyor:
                          </p>
                          <div className="proposal-track-tags">
                            {missingWithoutUrl.slice(0, 6).map((track, idx) => (
                              <span key={idx} className="proposal-track-tag">
                                {track.title}
                              </span>
                            ))}
                            {missingWithoutUrl.length > 6 && (
                              <span className="proposal-track-tag more">
                                +{missingWithoutUrl.length - 6} parça daha
                              </span>
                            )}
                          </div>
                          <p className="proposal-question">
                            Bu parçalar YouTube üzerinde <strong>şarkı adıyla aratılarak (ytsearch)</strong> ilk sıradaki sonuç indirilsin mi?
                            <br />
                            <small className="proposal-note">
                              * Bu arama işlemi yalnızca bağlantısı (URL) bulunmayan bu {missingWithoutUrl.length} dosya için uygulanır.
                            </small>
                          </p>
                          <div className="proposal-buttons">
                            <button
                              type="button"
                              className="spotify-primary"
                              onClick={() => void startImportDownload(importMissing, true)}
                            >
                              Evet, Ad Aramasıyla İndir (Tümünü İndir)
                            </button>
                            {missingWithUrl.length > 0 && (
                              <button
                                type="button"
                                className="proposal-secondary-btn"
                                onClick={() => void startImportDownload(missingWithUrl, false)}
                              >
                                Hayır, Yalnızca URL'si Olanları İndir ({missingWithUrl.length} parça)
                              </button>
                            )}
                            <button
                              type="button"
                              className="proposal-cancel-btn"
                              onClick={() => setShowSearchPrompt(false)}
                            >
                              Vazgeç
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="import-action-buttons">
                          <button
                            type="button"
                            className="spotify-primary"
                            onClick={handleImportDownloadClick}
                          >
                            Eksikleri İndir ({importMissing.length} parça)
                          </button>
                          <button type="button" onClick={dismissImport}>
                            Vazgeç
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {importProgress && isDownloadingImport && (
                    <div className="import-progress">
                      <div className="import-progress-header">
                        <strong>
                          {importProgress.current}/{importProgress.total}
                        </strong>
                        <span>
                          {importProgress.status === 'downloading' && `İndiriliyor: ${importProgress.currentTrack}`}
                          {importProgress.status === 'completed' && `✓ ${importProgress.currentTrack}`}
                          {importProgress.status === 'failed' && `✗ ${importProgress.currentTrack}`}
                        </span>
                      </div>
                      <div className="import-progress-bar">
                        <div
                          className="import-progress-fill"
                          style={{ width: `${(importProgress.current / importProgress.total) * 100}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {importError && <div className="inline-error">{importError}</div>}
                </div>
              )}

              <div className="library-tools">
                <label>
                  <span>Kitaplıkta ara</span>
                  <Icon name="search" />
                  <input
                    type="search"
                    value={librarySearchQuery}
                    onChange={(event) => setLibrarySearchQuery(event.target.value)}
                    placeholder="Şarkı, sanatçı, albüm veya dosya ara"
                  />
                </label>
                <label>
                  <span>Sırala</span>
                  <select value={librarySort} onChange={(event) => setLibrarySort(event.target.value as LibrarySort)}>
                    <option value="name-asc">Ada göre A-Z</option>
                    <option value="name-desc">Ada göre Z-A</option>
                    <option value="date-desc">Tarihe göre yeni</option>
                    <option value="date-asc">Tarihe göre eski</option>
                  </select>
                </label>
              </div>

              <div className="track-table-heading" aria-hidden="true"><span>#</span><span /><span>PARÇA</span><span>FORMAT</span><span /></div>
              {renderTrackList()}
              <p className="library-status" role="status">{statusMessage}</p>
            </section>
          )}

          {activeTab === 'playlists' && (
            <section className="library-page">
              <div className="playlists-page-head">
                <div>
                  <p className="eyebrow">Koleksiyon</p>
                  <h1>Her ruh haline<br /><GradientText>bir çalma listesi.</GradientText></h1>
                  <p>
                    {libraryFolder
                      ? `${playlists.length} kişisel seçki. Bir sonraki anın müziği burada.`
                      : 'Çalma listelerini görmek ve oluşturmak için bir müzik klasörü seç.'}
                  </p>
                </div>
                <button
                  type="button"
                  className="spotify-primary new-playlist-btn"
                  onClick={openCreatePlaylistModal}
                  disabled={!libraryFolder}
                >
                  <Icon name="plus" />
                  Yeni Çalma Listesi
                </button>
              </div>

              {listeningHistory.cloudConfigured && (
                <section className="settings-card listening-history-sync cloud-library" aria-label="Bulut çalma listeleri">
                  <div className="cloud-library-header">
                    <div>
                      <h2>Bulut çalma listeleri</h2>
                      {cloudPlaylists.state?.status && <p role="status">{cloudPlaylists.state.status}</p>}
                    </div>
                    <div className="collection-actions">
                      {listeningHistory.user ? (
                        <button type="button" onClick={() => void restorePlaylists()}
                          disabled={!libraryFolder || isRestoringPlaylists || isLoading}>
                          {isRestoringPlaylists ? 'Geri yükleniyor…' : 'Buluttan geri yükle'}
                        </button>
                      ) : (
                        <button type="button" onClick={() => setActiveTab('history')}>Bulut için giriş yap</button>
                      )}
                    </div>
                  </div>
                  {cloudPlaylists.state?.error && <p className="inline-error" role="alert">{cloudPlaylists.state.error}</p>}
                </section>
              )}

              {playlists.length === 0 ? (
                <div className="spotify-empty playlists-empty-state">
                  <div className="empty-icon-wrap">
                    <Icon name="music" />
                  </div>
                  <strong>Henüz bir çalma listesi oluşturulmadı</strong>
                  <span>Şarkılarını temalara göre düzenlemek için yeni bir çalma listesi oluştur.</span>
                  <button
                    type="button"
                    className="spotify-primary"
                    onClick={openCreatePlaylistModal}
                    disabled={!libraryFolder}
                  >
                    <Icon name="plus" />
                    İlk Çalma Listeni Oluştur
                  </button>
                </div>
              ) : (
                <div className="playlists-grid">
                  {playlists.map((pl) => (
                    <SpotlightCard
                      as="article"
                      key={pl.id}
                      className="playlist-card"
                      onClick={() => {
                        setSelectedPlaylistId(pl.id)
                        setActiveTab('playlist-detail')
                      }}
                    >
                      <div className="playlist-card-cover-wrap">
                        <PlaylistCoverCard playlist={pl} resolveTrack={resolvePlaylistTrack} size="medium" />
                        <button
                          type="button"
                          className="playlist-card-play-btn"
                          title={`"${pl.name}" listesini çal`}
                          onClick={(e) => {
                            e.stopPropagation()
                            playPlaylist(pl, 0)
                          }}
                          disabled={pl.tracks.length === 0}
                        >
                          <Icon name="play" />
                        </button>
                      </div>
                      <div className="playlist-card-info">
                        <h3 title={pl.name}>
                          <button type="button" className="playlist-title-button" onClick={(event) => {
                            event.stopPropagation()
                            setSelectedPlaylistId(pl.id)
                            setActiveTab('playlist-detail')
                          }}>{pl.name}</button>
                        </h3>
                        <p>{pl.description || `${pl.tracks.length} parça`}</p>
                        <span className="playlist-card-tag">
                          <Icon name="music" /> {pl.tracks.length} parça · Sana özel
                        </span>
                      </div>
                    </SpotlightCard>
                  ))}
                </div>
              )}
            </section>
          )}

          {activeTab === 'playlist-detail' && (
            <section className="library-page playlist-detail-page">
              {!selectedPlaylist ? (
                <div className="spotify-empty">
                  <strong>Çalma listesi seçilmedi</strong>
                  <span>Lütfen sol menüden veya listeden bir çalma listesi seç.</span>
                  <button type="button" className="spotify-primary" onClick={() => setActiveTab('playlists')}>
                    Listelere dön
                  </button>
                </div>
              ) : (
                <>
                  <div className="library-banner playlist-banner">
                    <div className="large-cover playlist-large-cover">
                      <PlaylistCoverCard playlist={selectedPlaylist} resolveTrack={resolvePlaylistTrack} size="large" />
                    </div>
                    <div>
                      <div className="playlist-banner-eyebrow-row">
                        <span className="eyebrow">Çalma Listesi</span>
                        <span className="playlist-json-badge">Sana özel seçki</span>
                      </div>
                      <h1>{selectedPlaylist.name}</h1>
                      {selectedPlaylist.description && (
                        <p className="playlist-description-text">{selectedPlaylist.description}</p>
                      )}
                      <p className="playlist-meta-line">
                        {selectedPlaylist.tracks.length} parça • {playablePlaylistCount} oynatılabilir
                      </p>

                      <div className="banner-actions">
                        <button
                          type="button"
                          className="round-play"
                          onClick={() => playPlaylist(selectedPlaylist, 0)}
                          disabled={playablePlaylistCount === 0}
                          title="Listeyi Çal"
                        >
                          <Icon name="play" />
                        </button>
                        <button
                          type="button"
                          onClick={() => playPlaylist(selectedPlaylist, 0, true)}
                          disabled={playablePlaylistCount < 2}
                          title="Karışık Çal"
                        >
                          <Icon name="shuffle" />
                          Karışık Çal
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAddTracksFilter('')
                            setIsAddTracksModalOpen(true)
                          }}
                          title="Kütüphaneden şarkı ekle"
                        >
                          <Icon name="plus" />
                          Şarkı Ekle
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditPlaylistModal(selectedPlaylist)}
                          title="Listeyi düzenle"
                        >
                          <Icon name="edit" />
                          Düzenle
                        </button>
                        {missingPlaylistTracks.length > 0 && (
                          <button type="button" onClick={downloadMissingPlaylistTracks}
                            disabled={isDownloadingImport || isAnalyzing || isRestoringPlaylists}>
                            <Icon name="download" /> Eksik parçaları indir
                          </button>
                        )}
                        <button
                          type="button"
                          className="danger-btn"
                          onClick={() => handleDeletePlaylist(selectedPlaylist)}
                          title="Listeyi sil"
                        >
                          <Icon name="trash" />
                          Sil
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="library-tools playlist-tools">
                    <label>
                      <span>Listede ara</span>
                      <input
                        type="search"
                        value={playlistSearchQuery}
                        onChange={(e) => setPlaylistSearchQuery(e.target.value)}
                        placeholder="Bu listede şarkı ara..."
                      />
                    </label>
                    <button
                      type="button"
                      className="spotify-primary add-songs-btn"
                      onClick={() => {
                        setAddTracksFilter('')
                        setIsAddTracksModalOpen(true)
                      }}
                    >
                      <Icon name="plus" />
                      Şarkı Ekle
                    </button>
                  </div>

                  <div className="track-table playlist-track-table">
                    {selectedPlaylist.tracks.length === 0 ? (
                      <div className="spotify-empty">
                        <strong>Bu çalma listesi boş</strong>
                        <span>Kitaplığından şarkı ekleyerek listeni doldur.</span>
                        <button
                          type="button"
                          className="spotify-primary"
                          onClick={() => {
                            setAddTracksFilter('')
                            setIsAddTracksModalOpen(true)
                          }}
                        >
                          <Icon name="plus" />
                          Şarkı Ekle
                        </button>
                      </div>
                    ) : visiblePlaylistTracks.length === 0 ? (
                      <div className="spotify-empty">Arama kriterine uygun parça bulunamadı.</div>
                    ) : (
                      visiblePlaylistTracks.map(({ track, index: originalIndex }, index) => {
                        const playable = isTrackPlayable(track)
                        const active = track.id === currentTrack?.id

                        return (
                          <div
                            key={originalIndex}
                            className={`track-row playlist-draggable-row${active ? ' active' : ''}${
                              playable ? '' : ' disabled'
                            }${draggedPlaylistTrackIndex === originalIndex ? ' dragging' : ''}`}
                            draggable
                            onClick={() => playable && playPlaylist(selectedPlaylist, originalIndex)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                if (e.target === e.currentTarget) {
                                  e.preventDefault()
                                  if (playable) {
                                    playPlaylist(selectedPlaylist, originalIndex)
                                  }
                                }
                              }
                            }}
                            onDragStart={(e) => {
                              e.dataTransfer.effectAllowed = 'move'
                              setDraggedPlaylistTrackIndex(originalIndex)
                            }}
                            onDragOver={(e) => {
                              e.preventDefault()
                              e.dataTransfer.dropEffect = 'move'
                            }}
                            onDrop={(e) => {
                              e.preventDefault()
                              if (draggedPlaylistTrackIndex !== null) {
                                void handleReorderPlaylistTracks(
                                  selectedPlaylist.id,
                                  draggedPlaylistTrackIndex,
                                  originalIndex,
                                )
                                setDraggedPlaylistTrackIndex(null)
                              }
                            }}
                            onDragEnd={() => setDraggedPlaylistTrackIndex(null)}
                          >
                            <span className="track-number">{String(index + 1).padStart(2, '0')}</span>
                            <TrackRowCover track={track} active={active} isPlaying={isPlaying} />
                            <span className="track-copy">
                              <strong>{track.title}</strong>
                              <small>{track.filePath ? track.fileName : 'Bu cihazda eksik'}</small>
                            </span>
                            <span className="track-format">{track.extension.toUpperCase()}</span>
                            <button
                              type="button"
                              className="track-remove-btn"
                              title="Listeden çıkar"
                              onClick={(e) => {
                                e.stopPropagation()
                                void handleRemoveTrackFromPlaylist(selectedPlaylist.id, originalIndex)
                              }}
                            >
                              <Icon name="trash" />
                            </button>
                          </div>
                        )
                      })
                    )}
                  </div>
                </>
              )}
            </section>
          )}

          {activeTab === 'queue' && (
            <section className="library-page">
              <div className="section-head page-head">
                <div>
                  <p className="eyebrow">Sıra</p>
                  <h1>Çalma Sırası</h1>
                  <p className="page-description">Akış sana kalmış. Parçaları sürükle, sıradaki anı sen belirle.</p>
                </div>
              </div>
              <div
                className="track-table queue-track-table"
                onDragOver={(event) => {
                  if (!draggedQueueTrackId) return
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                }}
                onDragLeave={(event) => {
                  if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) {
                    return
                  }
                  const bounds = event.currentTarget.getBoundingClientRect()
                  if (
                    event.clientX < bounds.left || event.clientX > bounds.right ||
                    event.clientY < bounds.top || event.clientY > bounds.bottom
                  ) {
                    setQueueDropTarget(null)
                  }
                }}
                onDrop={(event) => {
                  if (!draggedQueueTrackId) return
                  event.preventDefault()
                  moveQueueTrack(queueDropTarget)
                  clearQueueDrag()
                }}
              >
                {queue.length === 0 ? (
                  <div className="spotify-empty">Çalma sırası boş.</div>
                ) : (
                  queue.map((track, index) => (
                    <button
                      key={track.id}
                      type="button"
                      className={`track-row queue-draggable${track.id === currentTrack?.id ? ' active' : ''}${
                        track.id === draggedQueueTrackId ? ' dragging' : ''
                      }${
                        queueDropTarget?.trackId === track.id ? ` queue-drop-${queueDropTarget.position}` : ''
                      }`}
                      draggable
                      onClick={() => startTrack(track.id)}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = 'move'
                        event.dataTransfer.setData('text/plain', track.id)
                        setQueueDropTarget(null)
                        setDraggedQueueTrackId(track.id)
                      }}
                      onDragOver={(event) => {
                        if (!draggedQueueTrackId) return
                        event.preventDefault()
                        event.dataTransfer.dropEffect = 'move'
                        const target = getQueueDropTarget(event, track.id)
                        setQueueDropTarget((previous) =>
                          previous?.trackId === target?.trackId && previous?.position === target?.position ? previous : target,
                        )
                      }}
                      onDrop={(event) => {
                        if (!draggedQueueTrackId) return
                        event.preventDefault()
                        event.stopPropagation()
                        moveQueueTrack(getQueueDropTarget(event, track.id))
                        clearQueueDrag()
                      }}
                      onDragEnd={clearQueueDrag}
                    >
                      <span className="track-number">{String(index + 1).padStart(2, '0')}</span>
                      <TrackRowCover track={track} active={track.id === currentTrack?.id} isPlaying={isPlaying} />
                      <span className="track-copy">
                        <strong>{track.title}</strong>
                        <small>{track.fileName}</small>
                      </span>
                      <span className="track-format">Sıra</span>
                    </button>
                  ))
                )}
              </div>
            </section>
          )}

          {activeTab === 'search' && (
            <section className="download-page">
              <div className="section-head page-head">
                <div>
                  <p className="eyebrow">YENİ SESLERE YER AÇ</p>
                  <h1>Sıradaki <GradientText>keşfin.</GradientText></h1>
                  <p className="page-description">Bir şarkıyla başlar. Ara, indir, koleksiyonuna kat.</p>
                </div>
              </div>

              <div className="download-layout">
                <form className="download-search-card" onSubmit={runSearch}>
                  <label>
                    <span>Şarkı ara</span>
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder="örn. sanatçı - şarkı adı"
                    />
                  </label>
                  <button type="submit" className="spotify-primary" disabled={isSearching}>
                    {isSearching ? 'Aranıyor...' : 'Ara'}
                  </button>
                </form>

                <div className="settings-card">
                  <div className="setting-row">
                    <div>
                      <strong>Hedef klasör</strong>
                      <span>{downloadFolderPath || 'Henüz seçilmedi'}</span>
                    </div>
                    <button type="button" onClick={chooseDownloadFolder}>
                      Klasör seç
                    </button>
                  </div>

                  <label className="select-row">
                    <span>Çerez kaynağı</span>
                    <select value={cookiesFromBrowser} onChange={(event) => setCookiesFromBrowser(event.target.value)}>
                      {COOKIE_BROWSER_OPTIONS.map((option) => (
                        <option key={option.value || 'none'} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p style={{ fontSize: '0.8rem', opacity: 0.75, margin: '-0.35rem 0 0.85rem 0', lineHeight: 1.4 }}>
                    YouTube indirmeleri için Firefox önerilir. Brave/Chrome tarayıcıları Windows'ta çerezleri şifreli (DPAPI) tuttuğu için doğrudan aktarılamaz.
                  </p>

                  <div className="setting-row">
                    <div>
                      <strong>yt-dlp</strong>
                      <span>Sürümü kontrol et ve güncelle.</span>
                    </div>
                    <button type="button" onClick={updateYtDlp} disabled={isUpdatingYtDlp}>
                      {isUpdatingYtDlp ? 'Kontrol...' : 'Sürüm kontrol'}
                    </button>
                  </div>
                </div>
              </div>

              {searchError && <div className="inline-error">{searchError}</div>}
              <div className="download-status">{downloadStatus}</div>

              <div className="result-list">
                {searchResults.length === 0 ? (
                  <div className="spotify-empty">
                    <strong>Arama sonucu bekleniyor</strong>
                    <span>Bir şarkı ara ve sonuçlardan istediğini indir.</span>
                  </div>
                ) : (
                  searchResults.map((result) => {
                    const downloading = Boolean(activeDownloadUrls[result.webpageUrl])

                    return (
                      <article key={result.webpageUrl} className="result-card">
                        {result.thumbnailUrl ? (
                          <img src={result.thumbnailUrl} alt="" />
                        ) : (
                          <div className="result-placeholder">
                            <Icon name="music" />
                          </div>
                        )}
                        <div>
                          <h3>{result.title}</h3>
                          <p>{result.uploader}</p>
                          <span>{result.webpageUrl}</span>
                        </div>
                        <small>{result.durationText}</small>
                        <button
                          type="button"
                          className="spotify-primary"
                          onClick={() => {
                            void handleDownload(result)
                          }}
                          disabled={downloading || !downloadFolderPath}
                        >
                          {downloading ? 'İndiriliyor...' : 'İndir'}
                        </button>
                      </article>
                    )
                  })
                )}
              </div>
            </section>
          )}
        </section>
      </main>

      <footer className="player-bar">
        <div className="now-playing">
          <div
            className={`player-cover${currentTrackCoverUrl ? ' has-image' : ''}`}
            onClick={() => currentTrackCoverUrl && setIsCoverPreviewOpen(true)}
            title={currentTrackCoverUrl ? 'Görseli büyütmek için tıkla' : undefined}
          >
            {currentTrackCoverUrl ? (
              <img src={currentTrackCoverUrl} alt={currentTrack?.title ?? ''} className="player-cover-image" />
            ) : (
              <Icon name="music" />
            )}
          </div>
          <div>
            <strong>{currentTrack?.title ?? 'Çalan Şarkı'}</strong>
            <span>{currentTrackCredits || currentTrack?.fileName || 'Çalmaya başlamak için bir parça seç.'}</span>
          </div>
          <button
            type="button"
            className={`like-button${isCurrentTrackLiked ? ' accent' : ''}`}
            aria-label={isCurrentTrackLiked ? 'Beğeniyi kaldır' : 'Beğen'}
            aria-pressed={isCurrentTrackLiked}
            aria-busy={isSavingLike}
            title={isCurrentTrackLiked ? 'Beğendiklerim listesinden çıkar' : 'Beğendiklerim listesine ekle'}
            onClick={() => void toggleCurrentTrackLike()}
            disabled={!currentTrack || !libraryFolder || isLoading || isSavingLike}
          >
            <Icon name="heart" />
          </button>
          <button
            type="button"
            aria-label="Çalma listesine ekle"
            title="Çalma listesine ekle"
            onClick={() => currentTrack && setTrackToAddToPlaylist(currentTrack)}
            disabled={!currentTrack}
          >
            <Icon name="plus" />
          </button>
        </div>

        <div className="player-controls">
          <div className="player-buttons">
            <button type="button" className={isShuffled ? 'accent' : ''} onClick={toggleShuffle} disabled={playableLibraryTracks.length < 2} aria-label="Karışık çal" aria-pressed={isShuffled}>
              <Icon name="shuffle" />
            </button>
            <button type="button" onClick={goToPreviousTrack} disabled={!currentTrack} aria-label="Önceki parça">
              <Icon name="previous" />
            </button>
            <button type="button" className="play-button" onClick={togglePlayPause} disabled={!currentTrack} aria-label={isPlaying ? 'Duraklat' : 'Oynat'}>
              <Icon name={isPlaying ? 'pause' : 'play'} />
            </button>
            <button type="button" onClick={goToNextTrack} disabled={!currentTrack} aria-label="Sonraki parça">
              <Icon name="next" />
            </button>
            <button
              type="button"
              className={`repeat-button${repeatMode !== 'off' ? ' accent' : ''}`}
              onClick={() => setRepeatMode((mode) => mode === 'off' ? 'once' : mode === 'once' ? 'one' : 'off')}
              disabled={!currentTrack}
              aria-label={REPEAT_LABELS[repeatMode]}
              aria-pressed={repeatMode !== 'off'}
              title={REPEAT_LABELS[repeatMode]}
            >
              <Icon name="repeat" />
              {repeatMode !== 'off' && (
                <span className="repeat-mode-badge" aria-hidden="true">{repeatMode === 'once' ? '1' : '∞'}</span>
              )}
            </button>
          </div>
          <div className="progress-line">
            <span>{formatTime(currentTime)}</span>
            <input
              type="range"
              min="0"
              max="100"
              value={progressPercent}
              onChange={(event) => seekToPercent(Number(event.target.value))}
              aria-label="İlerleme"
            />
            <span>{formatTime(duration)}</span>
          </div>
        </div>

        <div className="volume-controls">
          <button
            type="button"
            className={activeTab === 'queue' ? 'accent' : ''}
            onClick={() => setActiveTab('queue')}
            aria-label="Çalma kuyruğunu aç"
            aria-pressed={activeTab === 'queue'}
            title="Çalma kuyruğu"
          >
            <Icon name="queue" />
          </button>
          <span>
            <Icon name="volume" />
          </span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={volume}
            onChange={(event) => setVolume(Number(event.target.value))}
            aria-label="Ses"
          />
        </div>

        <audio
          ref={audioRef}
          src={audioSourceUrl || undefined}
          onEnded={handleTrackEnded}
          onPlaying={({ currentTarget }) => {
            if (!currentTrack?.webpageUrl || !audioSourceUrl || loadedTrackPath !== currentTrack.filePath ||
                currentTarget.currentSrc !== audioSourceUrl || recordedAudioSourceRef.current === audioSourceUrl) return

            recordedAudioSourceRef.current = audioSourceUrl
            void listeningHistory.record(currentTrack.webpageUrl)
          }}
          onLoadedMetadata={(event) => {
            event.currentTarget.volume = volume
            setDuration(event.currentTarget.duration)
          }}
          onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onError={() => setErrorMessage('Bu ses dosyası oynatılamadı.')}
        />
      </footer>

      {isCoverPreviewOpen && (currentTrackCoverUrl || bannerCoverUrl) && (
        <div
          className="cover-modal-backdrop"
          onClick={() => setIsCoverPreviewOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <div className="cover-modal-card" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="cover-modal-close"
              onClick={() => setIsCoverPreviewOpen(false)}
              aria-label="Kapat"
            >
              ✕
            </button>
            <div className="cover-modal-image-wrap">
              <img
                src={(currentTrackCoverUrl || bannerCoverUrl)!}
                alt={currentTrack?.title ?? 'Albüm kapağı'}
                className="cover-modal-img"
              />
            </div>
            <div className="cover-modal-info">
              <h3>{currentTrack?.title ?? 'Albüm Kapağı'}</h3>
              <p>{currentTrack?.fileName ?? (libraryFolder ? formatFolderName(libraryFolder) : '')}</p>
            </div>
          </div>
        </div>
      )}

      {isPlaylistModalOpen && (
        <div className="modal-backdrop" onClick={() => setIsPlaylistModalOpen(false)}>
          <div className="modal-card modal-small" onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleSavePlaylistModal}>
              <div className="modal-head">
                <div>
                  <h2>{editingPlaylist ? 'Çalma Listesini Düzenle' : 'Yeni Çalma Listesi'}</h2>
                  <p>Yeni bir ruh hali, yeni bir seçki.</p>
                </div>
                <button type="button" className="modal-close-btn" onClick={() => setIsPlaylistModalOpen(false)}>
                  ✕
                </button>
              </div>

              <div className="modal-body">
                <label className="modal-field">
                  <span>Çalma Listesi Adı *</span>
                  <input
                    type="text"
                    value={playlistNameInput}
                    onChange={(e) => setPlaylistNameInput(e.target.value)}
                    placeholder="örn. 90'lar Rock, Akustik, Favoriler"
                    required
                    autoFocus
                  />
                </label>

                <label className="modal-field">
                  <span>Açıklama (İsteğe bağlı)</span>
                  <textarea
                    value={playlistDescInput}
                    onChange={(e) => setPlaylistDescInput(e.target.value)}
                    placeholder="Liste hakkında kısa bir not..."
                    rows={3}
                  />
                </label>

                <div className="modal-storage-info">
                  <Icon name="folder" />
                  <span>
                    Çalma listen müzik kitaplığında saklanır; yeniden açtığında seni burada bekler.
                  </span>
                </div>
              </div>

              <div className="modal-actions">
                <button type="button" onClick={() => setIsPlaylistModalOpen(false)}>
                  İptal
                </button>
                <button type="submit" className="spotify-primary">
                  {editingPlaylist ? 'Değişiklikleri Kaydet' : 'Oluştur'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isAddTracksModalOpen && selectedPlaylist && (
        <div className="modal-backdrop" onClick={() => setIsAddTracksModalOpen(false)}>
          <div className="modal-card modal-large" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <h2>"{selectedPlaylist.name}" Listesine Şarkı Ekle</h2>
                <p>Kitaplığındaki şarkılardan seçip tek tıkla listene ekle.</p>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setIsAddTracksModalOpen(false)}>
                ✕
              </button>
            </div>

            <div className="modal-search">
              <Icon name="search" />
              <input
                type="search"
                value={addTracksFilter}
                onChange={(e) => setAddTracksFilter(e.target.value)}
                placeholder="Şarkı adı veya dosya ara..."
                autoFocus
              />
            </div>

            <div className="modal-track-list">
              {playableLibraryTracks
                .filter((t) => {
                  const q = addTracksFilter.trim().toLowerCase()
                  if (!q) return true
                  return t.title.toLowerCase().includes(q) || t.fileName.toLowerCase().includes(q)
                })
                .map((track) => {
                  const existingIndex = selectedPlaylist.tracks.findIndex((entry) => playlistHasTrack(entry, track))

                  return (
                    <div key={track.id} className="modal-track-row">
                      <TrackRowCover track={track} active={false} isPlaying={false} />
                      <div className="modal-track-info">
                        <strong>{track.title}</strong>
                        <small>{track.fileName}</small>
                      </div>
                      {existingIndex >= 0 ? (
                        <button
                          type="button"
                          className="added-pill-btn"
                          onClick={() => {
                            void handleRemoveTrackFromPlaylist(selectedPlaylist.id, existingIndex)
                          }}
                          title="Listeden çıkar"
                        >
                          <Icon name="check" />
                          Eklendi
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="spotify-primary add-track-btn"
                          onClick={() => void handleAddTrackToPlaylist(track, selectedPlaylist.id)}
                        >
                          <Icon name="plus" />
                          Ekle
                        </button>
                      )}
                    </div>
                  )
                })}
            </div>

            <div className="modal-actions">
              <button type="button" className="spotify-primary" onClick={() => setIsAddTracksModalOpen(false)}>
                Tamamla
              </button>
            </div>
          </div>
        </div>
      )}

      {trackToAddToPlaylist && (
        <div className="modal-backdrop" onClick={() => setTrackToAddToPlaylist(null)}>
          <div className="modal-card modal-small" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <h2>Çalma Listesine Ekle</h2>
                <p className="track-target-title">{trackToAddToPlaylist.title}</p>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setTrackToAddToPlaylist(null)}>
                ✕
              </button>
            </div>

            <div className="modal-playlist-picker">
              <button
                type="button"
                className="create-new-in-picker-btn"
                onClick={() => {
                  setTrackToAddToPlaylist(null)
                  openCreatePlaylistModal()
                }}
              >
                <span className="picker-icon">
                  <Icon name="plus" />
                </span>
                <span>Yeni Çalma Listesi Oluştur</span>
              </button>

              <div className="picker-list">
                {playlists.length === 0 ? (
                  <div className="picker-empty">Henüz hiç çalma listesi yok. Önce bir liste oluştur.</div>
                ) : (
                  playlists.map((pl) => {
                    const alreadyIn = pl.tracks.some((entry) => playlistHasTrack(entry, trackToAddToPlaylist))

                    return (
                      <button
                        key={pl.id}
                        type="button"
                        className={`picker-item${alreadyIn ? ' already-added' : ''}`}
                        onClick={() => {
                          void handleAddTrackToPlaylist(trackToAddToPlaylist, pl.id)
                          setTrackToAddToPlaylist(null)
                        }}
                      >
                        <span className="picker-item-icon">
                          <Icon name="list" />
                        </span>
                        <span className="picker-item-name">{pl.name}</span>
                        <span className="picker-item-count">{pl.tracks.length} parça</span>
                        {alreadyIn && <span className="picker-item-badge">✓ Eklendi</span>}
                      </button>
                    )
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {toastMessage && (
        <div className="toast-notification" role="status" aria-live="polite">
          <span className="toast-icon">
            <Icon name="check" />
          </span>
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  )
}

export default App
