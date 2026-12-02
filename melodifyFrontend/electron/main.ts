import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { constants, Dirent, promises as fs } from 'node:fs'
import { parseFile, selectCover } from 'music-metadata'
import { getFfmpegArgs, getNodeRuntimeArg, getYtDlpPath } from './tools'
import { attachTaskbarMediaControls } from './taskbar'
import { getLegacyYouTubeId, getWebpageUrl, getYouTubeId, readTrackTags, writeDownloadSourceTags } from './trackMetadata'
import { ListeningHistory } from './listeningHistory'
import { createPlaylistTrackResolver, parseCloudPlaylist } from '../src/shared/cloudPlaylists'
import type {
  DownloadRequest,
  DownloadResult,
  ExportedLibrary,
  ExportedTrack,
  ExportResult,
  ImportAnalysis,
  ImportProgress,
  ImportResult,
  LibrarySnapshot,
  ListeningAccount,
  MediaControlState,
  MusicTrack,
  PickFolderResult,
  PickLibraryResult,
  Playlist,
  PlaylistTrack,
  SearchRequest,
  SearchResult,
  TrackPayload,
  TrashLibraryTrackResult,
  YtDlpUpdateResult,
} from '../src/shared/melodify'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SUPPORTED_EXTENSIONS = new Set([
  '.aac',
  '.flac',
  '.m4a',
  '.m4b',
  '.mp3',
  '.ogg',
  '.oga',
  '.opus',
  '.wav',
  '.webm',
])

const MIME_BY_EXTENSION: Record<string, string> = {
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.m4b': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.oga': 'audio/ogg',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm',
}

type AppState = {
  lastLibraryFolder?: string
  lastDownloadFolder?: string
}

const SUPPORTED_COOKIE_BROWSERS = new Set(['chrome', 'chromium', 'edge', 'firefox', 'brave', 'opera'])

const STATE_FILE_NAME = 'melodify-state.json'
// The installed app's Start menu shortcut wins when Explorer resolves a group
// icon. Keep development and portable windows out of that installed app group.
const APP_ID = !app.isPackaged
  ? 'com.yhcanbay.melodify.development'
  : process.env.PORTABLE_EXECUTABLE_FILE
    ? 'com.yhcanbay.melodify.portable'
    : 'com.yhcanbay.melodify'
const APP_ICON_FILE_NAME = process.platform === 'win32' ? 'melodify-icon.ico' : 'melodify-icon.png'

process.env.APP_ROOT = path.join(__dirname, '..')

export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL']
export const MAIN_DIST = path.join(process.env.APP_ROOT, 'dist-electron')
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist')

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL ? path.join(process.env.APP_ROOT, 'public') : RENDERER_DIST

let win: BrowserWindow | null
let taskbarMediaControls: ReturnType<typeof attachTaskbarMediaControls> | null = null
const isPrimaryInstance = app.requestSingleInstanceLock()

if (!isPrimaryInstance) {
  app.quit()
}

function getStateFilePath() {
  return path.join(app.getPath('userData'), STATE_FILE_NAME)
}

function getPublicAssetPath(fileName: string) {
  return path.join(process.env.VITE_PUBLIC, fileName)
}

async function readState(): Promise<AppState> {
  try {
    const raw = await fs.readFile(getStateFilePath(), 'utf8')
    const parsed = JSON.parse(raw) as AppState

    return {
      lastLibraryFolder: typeof parsed.lastLibraryFolder === 'string' ? parsed.lastLibraryFolder : undefined,
      lastDownloadFolder: typeof parsed.lastDownloadFolder === 'string' ? parsed.lastDownloadFolder : undefined,
    }
  } catch {
    return {}
  }
}

async function writeState(nextState: AppState) {
  await fs.mkdir(path.dirname(getStateFilePath()), { recursive: true })
  await fs.writeFile(getStateFilePath(), JSON.stringify(nextState, null, 2), 'utf8')
}

async function updateState(patch: Partial<AppState>) {
  const currentState = await readState()
  await writeState({ ...currentState, ...patch })
}

async function pathExists(targetPath: string) {
  try {
    await fs.access(targetPath)
    return true
  } catch {
    return false
  }
}

function isSupportedMusicFile(fileName: string) {
  return SUPPORTED_EXTENSIONS.has(path.extname(fileName).toLowerCase())
}

function getMimeType(filePath: string) {
  return MIME_BY_EXTENSION[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream'
}

function formatDuration(seconds: number | null | undefined) {
  if (!seconds || Number.isNaN(seconds)) {
    return 'Bilinmiyor'
  }

  const totalSeconds = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const remainingSeconds = totalSeconds % 60

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`
  }

  return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`
}

function normalizeDownloadFolder(folderPath: string) {
  return path.resolve(folderPath)
}

function normalizeCookieBrowser(browserName?: string | null) {
  const value = browserName?.trim().toLowerCase()

  if (!value) {
    return null
  }

  return SUPPORTED_COOKIE_BROWSERS.has(value) ? value : null
}

function runCommand(command: string, args: string[], cwd?: string) {
  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(command, args, {
      shell: false,
      windowsHide: true,
      cwd,
      env: {
        ...process.env,
        PYTHONUTF8: '1',
        PYTHONIOENCODING: 'utf-8',
      },
    })

    let stdout = ''
    let stderr = ''

    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')

    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk
    })

    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk
    })

    child.on('error', (error) => {
      reject(error)
    })

    child.on('close', (code) => {
      if (code === 0) {
        resolve({ stdout, stderr })
        return
      }

      reject(new Error(stderr.trim() || `Komut hata ile sonlandi. Kod: ${code ?? 'bilinmiyor'}`))
    })
  })
}

async function runYtDlp(args: string[], cwd?: string) {
  return runCommand(await getYtDlpPath(), ['--ignore-config', '--encoding', 'utf-8', ...args], cwd)
}

function getYouTubeWatchUrl(videoIdOrUrl: string) {
  if (videoIdOrUrl.startsWith('http://') || videoIdOrUrl.startsWith('https://')) {
    return videoIdOrUrl
  }

  return `https://www.youtube.com/watch?v=${videoIdOrUrl}`
}

function formatCommandOutput(stdout: string, stderr: string) {
  return [stdout.trim(), stderr.trim()].filter(Boolean).join('\n')
}

async function getYtDlpVersion() {
  const { stdout } = await runYtDlp(['--version'])
  return stdout.trim()
}

async function updateYtDlp(): Promise<YtDlpUpdateResult> {
  const previousVersion = await getYtDlpVersion()
  const { stdout, stderr } = await runYtDlp(['-U'])
  const currentVersion = await getYtDlpVersion()

  return {
    previousVersion,
    currentVersion,
    updated: previousVersion !== currentVersion,
    output: formatCommandOutput(stdout, stderr),
  }
}

async function collectMusicFiles(rootFolder: string): Promise<MusicTrack[]> {
  const tracks: MusicTrack[] = []

  async function visitDirectory(folderPath: string) {
    let entries: Dirent[]

    try {
      entries = await fs.readdir(folderPath, { withFileTypes: true })
    } catch {
      return
    }

    entries.sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: 'base' }))

    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name.toLowerCase() === 'melodify-playlists') {
        continue
      }

      const absolutePath = path.join(folderPath, entry.name)

      if (entry.isSymbolicLink()) {
        continue
      }

      if (entry.isDirectory()) {
        await visitDirectory(absolutePath)
        continue
      }

      if (!entry.isFile() || !isSupportedMusicFile(entry.name)) {
        continue
      }

      const extension = path.extname(entry.name)
      const fileStat = await fs.stat(absolutePath).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null
        throw error
      })
      if (!fileStat?.isFile()) continue
      const { title, webpageUrl, ...tags } = await readTrackTags(absolutePath)
      const legacyYouTubeId = webpageUrl ? undefined : getLegacyYouTubeId(entry.name)

      tracks.push({
        ...tags,
        id: absolutePath,
        title: title ?? path.basename(entry.name, extension),
        fileName: entry.name,
        filePath: absolutePath,
        extension: extension.replace(/^\./, '').toLowerCase(),
        modifiedTimeMs: fileStat.mtimeMs,
        youtubeId: getYouTubeId(webpageUrl) ?? legacyYouTubeId,
        webpageUrl: legacyYouTubeId ? getYouTubeWatchUrl(legacyYouTubeId) : webpageUrl,
      })
    }
  }

  await visitDirectory(rootFolder)

  tracks.sort((left, right) =>
    left.filePath.localeCompare(right.filePath, undefined, {
      numeric: true,
      sensitivity: 'base',
    }),
  )

  return tracks
}

async function buildLibrarySnapshot(folderPath: string): Promise<LibrarySnapshot> {
  return {
    folderPath,
    tracks: await collectMusicFiles(folderPath),
  }
}

async function trashLibraryTrack(filePath: unknown, syncToCloud: boolean): Promise<TrashLibraryTrackResult> {
  const { lastLibraryFolder } = await readState()
  if (!lastLibraryFolder || typeof filePath !== 'string' || !path.isAbsolute(filePath)) {
    throw new Error('Silinecek kitaplık parçası bulunamadı.')
  }

  const snapshot = await buildLibrarySnapshot(lastLibraryFolder)
  const track = snapshot.tracks.find((entry) => entry.filePath === filePath)
  if (!track) throw new Error('Dosya seçili kitaplıkta bulunamadı.')

  const tracks = snapshot.tracks.filter((entry) => entry.filePath !== filePath)
  const removedVideoId = syncToCloud && track.youtubeId && !tracks.some((entry) => entry.youtubeId === track.youtubeId)
    ? track.youtubeId
    : undefined
  const root = await fs.realpath(lastLibraryFolder)
  const target = path.join(root, path.relative(lastLibraryFolder, track.filePath))
  const original = await fs.lstat(target)

  const confirmation = await dialog.showMessageBox({
    type: 'warning',
    title: 'Parçayı sil',
    message: `“${track.fileName}” çöp kutusuna taşınsın mı?`,
    detail: removedVideoId ? 'Parçanın bulut kitaplığındaki kaydı da kaldırılacak.' : track.filePath,
    buttons: ['Vazgeç', 'Çöp kutusuna taşı'],
    cancelId: 0,
    defaultId: 0,
  })
  if (confirmation.response !== 1) return { canceled: true }

  const current = await fs.lstat(target)
  if (!current.isFile() || current.dev !== original.dev || current.ino !== original.ino ||
      current.mtimeMs !== original.mtimeMs || current.mtimeMs !== track.modifiedTimeMs ||
      await fs.realpath(target) !== target || (await readState()).lastLibraryFolder !== lastLibraryFolder) {
    throw new Error('Dosya veya kitaplık değişti. Kitaplığı yenileyip tekrar dene.')
  }

  await shell.trashItem(target)
  return { canceled: false, snapshot: { ...snapshot, tracks }, removedVideoId }
}

async function loadLastLibrarySnapshot(): Promise<LibrarySnapshot | null> {
  const state = await readState()

  if (!state.lastLibraryFolder) {
    return null
  }

  if (!(await pathExists(state.lastLibraryFolder))) {
    return null
  }

  return buildLibrarySnapshot(state.lastLibraryFolder)
}

async function loadLastDownloadFolder(): Promise<string | null> {
  const state = await readState()
  return state.lastDownloadFolder ?? null
}

async function pickMusicFolder(): Promise<PickLibraryResult> {
  const result = await dialog.showOpenDialog({
    title: 'Müzik klasörü seç',
    properties: ['openDirectory'],
  })

  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true }
  }

  const folderPath = result.filePaths[0]
  const snapshot = await buildLibrarySnapshot(folderPath)

  await updateState({ lastLibraryFolder: folderPath })

  return {
    canceled: false,
    snapshot,
  }
}

async function pickDownloadFolder(): Promise<PickFolderResult> {
  const result = await dialog.showOpenDialog({
    title: 'İndirme klasörü seç',
    properties: ['openDirectory'],
  })

  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true }
  }

  const folderPath = normalizeDownloadFolder(result.filePaths[0])
  await updateState({ lastDownloadFolder: folderPath })

  return {
    canceled: false,
    folderPath,
  }
}

async function searchWithYtDlp(request: SearchRequest): Promise<SearchResult[]> {
  const query = request.query.trim()

  if (!query) {
    return []
  }

  const limit = Math.max(1, Math.min(20, request.limit ?? 10))
  const { stdout } = await runYtDlp([
    '--no-js-runtimes',
    '--js-runtimes',
    getNodeRuntimeArg(),
    '--flat-playlist',
    '--dump-single-json',
    '--no-warnings',
    `ytsearch${limit}:${query}`,
  ])

  const parsed = JSON.parse(stdout) as {
    entries?: Array<{
      id?: string
      title?: string
      uploader?: string
      channel?: string
      duration?: number
      webpage_url?: string
      url?: string
      thumbnail?: string
      thumbnails?: Array<{ url?: string }>
    }>
  }

  return (parsed.entries ?? [])
    .filter((entry) => Boolean(entry.id || entry.url || entry.webpage_url))
    .map((entry, index) => {
      const idOrUrl = entry.id ?? entry.url ?? `${index}`

      return {
        id: idOrUrl,
        title: entry.title ?? 'Başlıksız sonuç',
        uploader: entry.uploader ?? entry.channel ?? 'Bilinmiyor',
        durationText: formatDuration(entry.duration),
        webpageUrl: entry.webpage_url ?? getYouTubeWatchUrl(idOrUrl),
        thumbnailUrl: entry.thumbnail ?? entry.thumbnails?.[0]?.url ?? '',
      }
    })
}

const DOWNLOAD_INFO_FIELDS = [
  'title', 'id', 'webpage_url', 'track', 'artist', 'artists', 'album', 'album_artist', 'album_artists',
  'album_type', 'track_number', 'disc_number', 'composer', 'composers', 'creator', 'creators', 'genre', 'genres',
  'channel', 'channel_id', 'channel_url', 'uploader', 'uploader_id', 'uploader_url', 'upload_date',
  'release_date', 'release_year', 'license', 'language', 'categories', 'tags', 'thumbnail', 'duration',
  'availability', 'view_count', 'like_count', 'comment_count',
].join(',')

function getDownloadFileStem(title: string) {
  const safeTitle = title.normalize('NFC').replace(/[\p{Cc}<>:"/\\|?*]/gu, '_')
  let stem = ''
  let byteLength = 0
  for (const character of safeTitle.replace(/^[.\s]+|[.\s]+$/g, '')) {
    byteLength += Buffer.byteLength(character)
    if (byteLength > 220) break
    stem += character
  }

  stem = stem.replace(/[.\s]+$/g, '') || 'Başlıksız parça'
  return /^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³]) *(?:\.|$)/i.test(stem) ? `_${stem}` : stem
}

async function publishDownload(stagedPath: string, folderPath: string, title: string, webpageUrl: string) {
  const stem = getDownloadFileStem(title)
  const youtubeId = getYouTubeId(webpageUrl)
  let canLink = true

  for (let index = 0; ; index++) {
    const fileName = index === 0 ? `${stem}.mp3` : `${stem}_${index}.mp3`
    const outputPath = path.join(folderPath, fileName)
    try {
      if (canLink) {
        try {
          await fs.link(stagedPath, outputPath)
        } catch (error) {
          const { code } = error as NodeJS.ErrnoException
          if (!code || !['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV'].includes(code)) throw error
          canLink = false
        }
      }

      if (!canLink) await fs.copyFile(stagedPath, outputPath, constants.COPYFILE_EXCL)
      return { fileName, outputPath }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error

      const existing = await fs.lstat(outputPath).catch(() => null)
      if (!existing?.isFile()) continue

      const { webpageUrl: existingUrl } = await readTrackTags(outputPath)
      if (existingUrl === webpageUrl || (youtubeId && getYouTubeId(existingUrl) === youtubeId)) {
        return { fileName, outputPath }
      }
    }
  }
}

async function downloadWithYtDlp(request: DownloadRequest): Promise<DownloadResult> {
  const downloadFolderPath = normalizeDownloadFolder(request.downloadFolderPath)
  const cookiesBrowser = normalizeCookieBrowser(request.cookiesFromBrowser)

  const args = [
    ...getFfmpegArgs(),
    '--no-js-runtimes',
    '--js-runtimes',
    getNodeRuntimeArg(),
    '--no-playlist',
    '--playlist-items',
    '1',
    '--no-warnings',
    '--newline',
    '--extract-audio',
    '--audio-format',
    'mp3',
    '--audio-quality',
    '0',
    '--embed-thumbnail',
    '--convert-thumbnails',
    'jpg',
    '--embed-metadata',
    '--parse-metadata',
    'title:(?s)(?P<meta_title>.+)',
    '--parse-metadata',
    '%(artists,artist|)l:(?P<meta_artist>.*)',
    '--parse-metadata',
    '%(release_date,release_year,upload_date|)s:(?P<meta_date>.*)',
    '--postprocessor-args',
    'Metadata+ffmpeg_o:-id3v2_version 3',
    '--output',
    'audio.%(ext)s',
    '--print',
    `after_move:%(.{${DOWNLOAD_INFO_FIELDS}})j`,
  ]

  if (cookiesBrowser) {
    args.push('--cookies-from-browser', cookiesBrowser)
  }

  await fs.mkdir(downloadFolderPath, { recursive: true })
  const workingFolder = await fs.mkdtemp(path.join(downloadFolderPath, '.melodify-download-'))
  try {
    const { stdout } = await runYtDlp([...args, '--', request.webpageUrl], workingFolder)
    const infoJson = stdout.trim()
    if (!infoJson) throw new Error('İndirme tamamlandı ancak MP3 dosyası bulunamadı.')

    const info = JSON.parse(infoJson) as Record<string, unknown>
    const title = typeof info.title === 'string' && info.title.trim() ? info.title : 'Başlıksız parça'
    const webpageUrl = getWebpageUrl(info.webpage_url) ?? getWebpageUrl(request.webpageUrl)
    if (!webpageUrl) throw new Error('İndirilen parçanın kaynak bağlantısı bulunamadı.')

    const taggedPath = path.join(workingFolder, 'tagged.mp3')
    await writeDownloadSourceTags(path.join(workingFolder, 'audio.mp3'), taggedPath, webpageUrl, info)
    return await publishDownload(taggedPath, downloadFolderPath, title, webpageUrl)
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error)
    if (errorMsg.includes('Failed to decrypt with DPAPI')) {
      throw new Error(
        'Seçilen tarayıcı (Brave/Chrome) çerezleri Windows DPAPI ile şifrelendiğinden okunamadı. Lütfen Ayarlar\'dan Çerez kaynağını "Firefox" olarak değiştirin.',
      )
    }
    if (errorMsg.includes('The page needs to be reloaded')) {
      throw new Error(
        'YouTube oturumu yenileme gerektiriyor. Firefox\'ta YouTube\'u açıp bir video oynatmayı deneyin veya çerez kaynağını "Yok" yapın.',
      )
    }
    throw error
  } finally {
    await fs.rm(workingFolder, { recursive: true, force: true }).catch((error: unknown) => {
      console.warn('Geçici indirme klasörü temizlenemedi.', error)
    })
  }
}

async function exportLibrary(): Promise<ExportResult> {
  const state = await readState()

  if (!state.lastLibraryFolder || !(await pathExists(state.lastLibraryFolder))) {
    throw new Error('Dışa aktarılacak bir kütüphane klasörü bulunamadı.')
  }

  const tracks = await collectMusicFiles(state.lastLibraryFolder)

  const exportData: ExportedLibrary = {
    version: '1.0',
    exportedAt: new Date().toISOString(),
    sourcePlatform: process.platform,
    tracks: tracks.map((track) => ({
      title: track.title,
      fileName: track.fileName,
      extension: track.extension,
      youtubeId: track.youtubeId ?? null,
      webpageUrl: track.webpageUrl ?? null,
    })),
  }

  const saveResult = await dialog.showSaveDialog({
    title: 'Kütüphaneyi dışa aktar',
    defaultPath: path.join(state.lastLibraryFolder, 'melodify-library.json'),
    filters: [{ name: 'Melodify Kütüphane', extensions: ['json'] }],
  })

  if (saveResult.canceled || !saveResult.filePath) {
    return { canceled: true }
  }

  await fs.writeFile(saveResult.filePath, JSON.stringify(exportData, null, 2), 'utf8')

  return { canceled: false, filePath: saveResult.filePath, trackCount: exportData.tracks.length }
}

async function analyzeImport(): Promise<ImportAnalysis> {
  const state = await readState()

  if (!state.lastLibraryFolder || !(await pathExists(state.lastLibraryFolder))) {
    throw new Error('Önce bir kütüphane klasörü seçmelisin.')
  }

  const openResult = await dialog.showOpenDialog({
    title: 'Kütüphane dosyasını içe aktar',
    filters: [{ name: 'Melodify Kütüphane', extensions: ['json'] }],
    properties: ['openFile'],
  })

  if (openResult.canceled || openResult.filePaths.length === 0) {
    return { canceled: true, total: 0, found: 0, missing: [] }
  }

  const raw = await fs.readFile(openResult.filePaths[0], 'utf8')
  const data = JSON.parse(raw) as ExportedLibrary

  if (!data?.version || !Array.isArray(data.tracks) || data.tracks.some((track) =>
    !track || typeof track.fileName !== 'string' || typeof track.title !== 'string',
  )) {
    throw new Error('Geçersiz kütüphane dosyası formatı.')
  }

  const existingTracks = await collectMusicFiles(state.lastLibraryFolder)
  const existingFileNames = new Set(existingTracks.map((track) => track.fileName.toLowerCase()))
  const existingYouTubeIds = new Set(existingTracks.flatMap((track) => track.youtubeId ?? []))

  const missing: ExportedTrack[] = []
  let found = 0

  for (const track of data.tracks) {
    const webpageUrl = getWebpageUrl(track.webpageUrl)
    const youtubeId = getYouTubeId(webpageUrl)
      ?? (typeof track.youtubeId === 'string' && /^[A-Za-z0-9_-]{11}$/.test(track.youtubeId) ? track.youtubeId : undefined)
      ?? getLegacyYouTubeId(track.fileName)
    const matches = youtubeId
      ? existingYouTubeIds.has(youtubeId)
      : existingFileNames.has(track.fileName.toLowerCase())

    if (matches) {
      found++
    } else {
      missing.push({
        ...track,
        youtubeId: youtubeId ?? null,
        webpageUrl: webpageUrl ?? (youtubeId ? getYouTubeWatchUrl(youtubeId) : null),
      })
    }
  }

  return { canceled: false, total: data.tracks.length, found, missing }
}

async function downloadMissingTracks(
  missingTracks: ExportedTrack[],
  cookiesFromBrowser?: string | null,
  allowSearchForMissingUrl: boolean = false,
): Promise<ImportResult> {
  const state = await readState()

  if (!state.lastLibraryFolder) {
    throw new Error('Kütüphane klasörü bulunamadı.')
  }

  const downloadFolder = state.lastLibraryFolder
  let downloaded = 0
  let failed = 0
  const errors: string[] = []

  for (let i = 0; i < missingTracks.length; i++) {
    const track = missingTracks[i]
    const hasUrl = Boolean(track.webpageUrl || track.youtubeId)

    // Önce URL'e sahip olup olmadığına bakılır
    if (!hasUrl && !allowSearchForMissingUrl) {
      failed++
      errors.push(`${track.title}: İndirme bağlantısı bulunamadı (ad araması onaylanmadı).`)

      win?.webContents.send('import:progress', {
        current: i + 1,
        total: missingTracks.length,
        currentTrack: track.title,
        status: 'failed',
        error: 'İndirme bağlantısı bulunamadı.',
      })
      continue
    }

    // URL varsa doğrudan URL kullanılır; URL yoksa sadece URL'si bulunmayan bu parça için ad araması yapılır
    const targetUrlOrQuery = hasUrl
      ? (track.webpageUrl ?? `https://www.youtube.com/watch?v=${track.youtubeId}`)
      : `ytsearch1:${track.title}`

    const trackLabel = hasUrl ? track.title : `${track.title} (Ad araması)`

    const progress: ImportProgress = {
      current: i + 1,
      total: missingTracks.length,
      currentTrack: trackLabel,
      status: 'downloading',
    }

    win?.webContents.send('import:progress', progress)

    try {
      await downloadWithYtDlp({
        webpageUrl: targetUrlOrQuery,
        downloadFolderPath: downloadFolder,
        cookiesFromBrowser: cookiesFromBrowser ?? null,
      })

      downloaded++

      win?.webContents.send('import:progress', {
        ...progress,
        status: 'completed',
      })
    } catch (error) {
      failed++
      const message = error instanceof Error ? error.message : 'Bilinmeyen hata'
      errors.push(`${track.title}: ${message}`)

      win?.webContents.send('import:progress', {
        ...progress,
        status: 'failed',
        error: message,
      })
    }
  }

  return { downloaded, failed, errors }
}

async function loadTrackPayload(filePath: string): Promise<TrackPayload | null> {
  try {
    const data = await fs.readFile(filePath)

    return {
      fileName: path.basename(filePath),
      mimeType: getMimeType(filePath),
      data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    }
  } catch {
    return null
  }
}

const coverCache = new Map<string, string | null>()
const MAX_COVER_CACHE_ENTRIES = 800

const FOLDER_COVER_FILE_NAMES = [
  'cover.jpg',
  'cover.jpeg',
  'cover.png',
  'cover.webp',
  'folder.jpg',
  'folder.jpeg',
  'folder.png',
  'folder.webp',
  'front.jpg',
  'front.jpeg',
  'front.png',
  'front.webp',
  'album.jpg',
  'album.jpeg',
  'album.png',
  'album.webp',
  'art.jpg',
  'art.jpeg',
  'art.png',
  'art.webp',
]

const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp']

function getImageMimeType(filePath: string) {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.png') return 'image/png'
  if (ext === '.webp') return 'image/webp'
  return 'image/jpeg'
}

async function extractCoverFromAudioOrFolder(filePath: string): Promise<string | null> {
  // 1. Try embedded metadata tags
  try {
    const metadata = await parseFile(filePath, { skipCovers: false })
    const cover = selectCover(metadata.common.picture) ?? metadata.common.picture?.[0]
    if (cover && cover.data && cover.data.length > 0) {
      const mime = cover.format || 'image/jpeg'
      const base64 = Buffer.from(cover.data).toString('base64')
      return `data:${mime};base64,${base64}`
    }
  } catch {
    // If music-metadata fails or file format has no tags, continue to folder check
  }

  // 2. Check same directory image candidates
  try {
    const dir = path.dirname(filePath)
    const baseName = path.basename(filePath, path.extname(filePath))

    for (const ext of IMAGE_EXTENSIONS) {
      const candidatePath = path.join(dir, `${baseName}${ext}`)
      if (await pathExists(candidatePath)) {
        const data = await fs.readFile(candidatePath)
        return `data:${getImageMimeType(candidatePath)};base64,${data.toString('base64')}`
      }
    }

    for (const fileName of FOLDER_COVER_FILE_NAMES) {
      const candidatePath = path.join(dir, fileName)
      if (await pathExists(candidatePath)) {
        const data = await fs.readFile(candidatePath)
        return `data:${getImageMimeType(candidatePath)};base64,${data.toString('base64')}`
      }
    }
  } catch {
    // Ignore folder access errors
  }

  return null
}

async function getTrackCover(filePath: string): Promise<string | null> {
  try {
    const fileStat = await fs.stat(filePath)
    const cacheKey = `${filePath}:${fileStat.mtimeMs}`
    if (coverCache.has(cacheKey)) {
      return coverCache.get(cacheKey) ?? null
    }

    const cover = await extractCoverFromAudioOrFolder(filePath)
    if (coverCache.size >= MAX_COVER_CACHE_ENTRIES) {
      const firstKey = coverCache.keys().next().value
      if (firstKey) coverCache.delete(firstKey)
    }
    coverCache.set(cacheKey, cover)
    return cover
  } catch {
    return null
  }
}

async function getTracksCovers(filePaths: string[]): Promise<Record<string, string | null>> {
  const result: Record<string, string | null> = {}
  await Promise.all(
    filePaths.map(async (filePath) => {
      result[filePath] = await getTrackCover(filePath)
    }),
  )
  return result
}

const PLAYLISTS_DIR_NAME = 'melodify-playlists'
const PLAYLISTS_FILE_NAME = 'melodify-playlists.json'

type RawPlaylistTrack = {
  filePath?: unknown
  relativePath?: unknown
  fileName?: unknown
  title?: unknown
  extension?: unknown
  addedAt?: unknown
  youtubeId?: unknown
}

type RawPlaylistData = {
  id?: unknown
  name?: unknown
  description?: unknown
  createdAt?: unknown
  updatedAt?: unknown
  tracks?: unknown
}

function normalizePlaylist(rawPlaylist: RawPlaylistData, folderPath: string): Playlist {
  const rawTracks: RawPlaylistTrack[] = Array.isArray(rawPlaylist.tracks) ? rawPlaylist.tracks : []
  const tracks: PlaylistTrack[] = rawTracks.map((item) => {
    let resolvedPath = ''
    if (typeof item.filePath === 'string' && item.filePath.trim()) {
      if (path.isAbsolute(item.filePath)) {
        resolvedPath = item.filePath
      } else {
        resolvedPath = path.resolve(folderPath, item.filePath)
      }
    } else if (typeof item.relativePath === 'string' && item.relativePath.trim()) {
      resolvedPath = path.resolve(folderPath, item.relativePath)
    } else if (item.filePath !== '' && typeof item.fileName === 'string' && item.fileName.trim()) {
      resolvedPath = path.resolve(folderPath, item.fileName)
    }

    return {
      filePath: resolvedPath,
      fileName: typeof item.fileName === 'string' ? item.fileName : path.basename(resolvedPath),
      title: typeof item.title === 'string' ? item.title : path.basename(resolvedPath, path.extname(resolvedPath)),
      extension:
        typeof item.extension === 'string'
          ? item.extension
          : path.extname(resolvedPath).replace(/^\./, '').toLowerCase(),
      addedAt: typeof item.addedAt === 'string' ? item.addedAt : undefined,
      youtubeId: typeof item.youtubeId === 'string' && /^[A-Za-z0-9_-]{11}$/.test(item.youtubeId)
        ? item.youtubeId : undefined,
    }
  })

  return {
    id: String(rawPlaylist.id || `pl_${Date.now()}`),
    name: String(rawPlaylist.name || 'Çalma Listesi'),
    description: typeof rawPlaylist.description === 'string' ? rawPlaylist.description : '',
    createdAt: typeof rawPlaylist.createdAt === 'string' ? rawPlaylist.createdAt : new Date().toISOString(),
    updatedAt: typeof rawPlaylist.updatedAt === 'string' ? rawPlaylist.updatedAt : new Date().toISOString(),
    tracks,
  }
}

async function loadPlaylistsFromFolder(folderPath: string): Promise<Playlist[]> {
  if (!folderPath || !(await pathExists(folderPath))) {
    return []
  }

  const playlistsMap = new Map<string, Playlist>()
  const playlistsDir = path.join(folderPath, PLAYLISTS_DIR_NAME)
  const singleFilePath = path.join(folderPath, PLAYLISTS_FILE_NAME)

  // 1. Check if melodify-playlists.json exists
  try {
    if (await pathExists(singleFilePath)) {
      const raw = await fs.readFile(singleFilePath, 'utf8')
      const parsed = JSON.parse(raw) as unknown
      const parsedObj = parsed as { playlists?: unknown } | null
      const list: RawPlaylistData[] = Array.isArray(parsed)
        ? (parsed as RawPlaylistData[])
        : Array.isArray(parsedObj?.playlists)
          ? (parsedObj?.playlists as RawPlaylistData[])
          : []
      for (const pl of list) {
        if (pl && pl.id && pl.name) {
          playlistsMap.set(String(pl.id), normalizePlaylist(pl, folderPath))
        }
      }
    }
  } catch (error) {
    console.error('melodify-playlists.json okunamadi:', error)
  }

  // 2. Check if melodify-playlists directory exists
  try {
    if (await pathExists(playlistsDir)) {
      const directoryIds = new Set<string>()
      const entries = await fs.readdir(playlistsDir, { withFileTypes: true })
      for (const entry of entries) {
        if (entry.isFile() && entry.name.toLowerCase().endsWith('.json')) {
          try {
            const raw = await fs.readFile(path.join(playlistsDir, entry.name), 'utf8')
            const parsed = JSON.parse(raw)
            if (parsed && parsed.id && parsed.name) {
              const playlist = normalizePlaylist(parsed, folderPath)
              const previous = playlistsMap.get(playlist.id)
              if (!directoryIds.has(playlist.id) || !previous || Date.parse(playlist.updatedAt) >= Date.parse(previous.updatedAt)) {
                playlistsMap.set(playlist.id, playlist)
              }
              directoryIds.add(playlist.id)
            }
          } catch (fileErr) {
            console.error(`Calma listesi dosyasi okunamadi: ${entry.name}`, fileErr)
          }
        }
      }
    }
  } catch (error) {
    console.error('melodify-playlists klasoru taranamadi:', error)
  }

  const result = Array.from(playlistsMap.values())
  result.sort((a, b) => {
    const timeA = new Date(a.updatedAt || a.createdAt || 0).getTime()
    const timeB = new Date(b.updatedAt || b.createdAt || 0).getTime()
    return timeB - timeA
  })

  return result
}

let playlistOperations = Promise.resolve()

function runPlaylistOperation<T>(operation: () => Promise<T>) {
  const result = playlistOperations.then(operation)
  playlistOperations = result.then(() => undefined, () => undefined)
  return result
}

async function writePlaylistJson(filePath: string, data: unknown) {
  const temporaryPath = `${filePath}.${randomUUID()}.tmp`
  await fs.writeFile(temporaryPath, JSON.stringify(data, null, 2), { encoding: 'utf8', flag: 'wx' })
  try {
    await fs.rename(temporaryPath, filePath)
  } finally {
    await fs.unlink(temporaryPath).catch(() => undefined)
  }
}

async function playlistFilesForId(directory: string, playlistId: string) {
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  const matches: string[] = []
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue
    const file = path.join(directory, entry.name)
    const raw = await fs.readFile(file, 'utf8')
    try {
      if (String(JSON.parse(raw)?.id) === playlistId) matches.push(file)
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error
    }
  }
  return matches
}

function portablePlaylist(playlist: Playlist, folderPath: string): Playlist {
  return {
    ...playlist,
    tracks: playlist.tracks.map((track) => ({
      ...track,
      filePath: (path.isAbsolute(track.filePath) ? path.relative(folderPath, track.filePath) : track.filePath)
        .replace(/\\/g, '/'),
    })),
  }
}

async function savePlaylistToFolder(folderPath: string, playlist: Playlist, preserveUpdatedAt = false): Promise<Playlist> {
  if (!folderPath) {
    throw new Error('Kutuphane klasoru belirtilmedi.')
  }

  const playlistsDir = path.join(folderPath, PLAYLISTS_DIR_NAME)
  await fs.mkdir(playlistsDir, { recursive: true })

  const cleanId = String(playlist.id || `pl_${Date.now()}`)
  const allPlaylists = await loadPlaylistsFromFolder(folderPath)
  const previous = allPlaylists.find((item) => item.id === cleanId)
  const previousTime = Date.parse(previous?.updatedAt ?? '') || 0
  const now = new Date(Math.max(Date.now(), previousTime + 1)).toISOString()
  const updatedPlaylist = portablePlaylist({
    ...playlist,
    id: cleanId,
    createdAt: playlist.createdAt || now,
    updatedAt: preserveUpdatedAt ? playlist.updatedAt : now,
    tracks: playlist.tracks || [],
  }, folderPath)
  const oldFiles = await playlistFilesForId(playlistsDir, cleanId)
  const name = Array.from(getDownloadFileStem(playlist.name || 'playlist')).slice(0, 40).join('')
  const idHash = createHash('sha256').update(cleanId).digest('hex')
  const filePath = path.join(playlistsDir, `${name}_${idHash}.json`)
  await writePlaylistJson(filePath, updatedPlaylist)
  const portableAll = [updatedPlaylist, ...allPlaylists.filter((item) => item.id !== cleanId)]
    .map((item) => portablePlaylist(item, folderPath))
  await writePlaylistJson(path.join(folderPath, PLAYLISTS_FILE_NAME), portableAll)
  for (const oldFile of oldFiles) {
    if (process.platform === 'win32' ? oldFile.toLowerCase() !== filePath.toLowerCase() : oldFile !== filePath) {
      await fs.unlink(oldFile)
    }
  }

  return normalizePlaylist(updatedPlaylist, folderPath)
}

async function deletePlaylistFromFolder(folderPath: string, playlistId: string): Promise<{ success: boolean }> {
  if (!folderPath) {
    return { success: false }
  }

  const entries = await playlistFilesForId(path.join(folderPath, PLAYLISTS_DIR_NAME), playlistId)
  const remaining = (await loadPlaylistsFromFolder(folderPath))
    .filter((playlist) => playlist.id !== playlistId)
    .map((playlist) => portablePlaylist(playlist, folderPath))
  await writePlaylistJson(path.join(folderPath, PLAYLISTS_FILE_NAME), remaining)
  for (const entry of entries) {
    await fs.unlink(entry)
  }

  return { success: true }
}

async function restoreCloudPlaylists(folderPath: unknown, payload: unknown) {
  const { lastLibraryFolder } = await readState()
  if (typeof folderPath !== 'string' || folderPath !== lastLibraryFolder || !await pathExists(folderPath)) {
    throw new Error('Geri yüklemek için bir kitaplık klasörü seç.')
  }
  if (!Array.isArray(payload)) throw new Error('Bulut çalma listeleri geçersiz.')

  const incoming = payload.map(parseCloudPlaylist)
  const local = new Map((await loadPlaylistsFromFolder(folderPath)).map((playlist) => [playlist.id, playlist]))
  const resolve = createPlaylistTrackResolver(await collectMusicFiles(folderPath))
  let restored = 0
  for (const playlist of incoming) {
    const existing = local.get(playlist.id)
    if (existing && Date.parse(existing.updatedAt) >= Date.parse(playlist.updatedAt)) continue

    const tracks = playlist.tracks.map((track) => {
      const match = resolve(track)
      return { ...track, filePath: match?.filePath ?? '', youtubeId: match?.youtubeId ?? track.youtubeId }
    })
    const saved = await savePlaylistToFolder(folderPath, { ...playlist, tracks }, true)
    local.set(saved.id, saved)
    restored++
  }

  return { restored, playlists: await loadPlaylistsFromFolder(folderPath) }
}

function createWindow() {
  const window = new BrowserWindow({
    show: false,
    width: 1440,
    height: 960,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: '#101119',
    title: 'Melodify',
    icon: getPublicAssetPath(APP_ICON_FILE_NAME),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.mjs'),
    },
  })
  win = window

  if (process.platform === 'win32') {
    const executable = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath
    window.setAppDetails({
      appId: APP_ID,
      appIconPath: app.isPackaged ? executable : getPublicAssetPath('melodify-icon.ico'),
      appIconIndex: 0,
      relaunchCommand: app.isPackaged ? `"${executable}"` : `"${executable}" "${app.getAppPath()}"`,
      relaunchDisplayName: 'Melodify',
    })
  }
  // Set the complete shell identity before showing the window; otherwise
  // Explorer can cache the host executable's icon for the taskbar group.
  taskbarMediaControls = attachTaskbarMediaControls(window, process.env.VITE_PUBLIC)

  if (VITE_DEV_SERVER_URL) {
    window.loadURL(VITE_DEV_SERVER_URL)
  } else {
    window.loadFile(path.join(RENDERER_DIST, 'index.html'))
  }
  window.show()

  window.on('closed', () => {
    taskbarMediaControls = null
    win = null
  })
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) {
      win.restore()
    }

    win.focus()
    return
  }

  createWindow()
})

function registerIpcHandlers() {
  const listeningHistory = new ListeningHistory(path.join(app.getPath('userData'), 'melodify-listening-history.json'))
  ipcMain.handle('listening:load', () => listeningHistory.load())
  ipcMain.handle('listening:record', (_event, videoUrl: string, account?: ListeningAccount) =>
    listeningHistory.record(videoUrl, account),
  )
  ipcMain.handle('listening:pending', (_event, account: ListeningAccount) => listeningHistory.pending(account))
  ipcMain.handle('listening:mark-synced', (_event, account: ListeningAccount, ids: string[]) =>
    listeningHistory.markSynced(account, ids),
  )
  ipcMain.handle('library:pick-folder', async () => pickMusicFolder())
  ipcMain.handle('library:load-last', async () => loadLastLibrarySnapshot())
  ipcMain.handle('library:trash-track', (event, filePath: unknown, syncToCloud: unknown) => {
    if (!win || event.sender !== win.webContents) throw new Error('Geçersiz kitaplık isteği.')
    return trashLibraryTrack(filePath, syncToCloud === true)
  })
  ipcMain.handle('library:load-last-download-folder', async () => loadLastDownloadFolder())
  ipcMain.handle('library:pick-download-folder', async () => pickDownloadFolder())
  ipcMain.handle('library:load-track-payload', async (_event, filePath: string) => loadTrackPayload(filePath))
  ipcMain.handle('library:load-track-cover', async (_event, filePath: string) => getTrackCover(filePath))
  ipcMain.handle('library:load-tracks-covers', async (_event, filePaths: string[]) => getTracksCovers(filePaths))
  ipcMain.handle('playlists:load-all', (_event, folderPath?: string) => runPlaylistOperation(async () => {
    const targetFolder = folderPath || (await readState()).lastLibraryFolder
    if (!targetFolder) return []
    return loadPlaylistsFromFolder(targetFolder)
  }))
  ipcMain.handle('playlists:save', (_event, folderPath: string, playlist: Playlist) => runPlaylistOperation(async () => {
    const targetFolder = folderPath || (await readState()).lastLibraryFolder
    return savePlaylistToFolder(targetFolder!, playlist)
  }))
  ipcMain.handle('playlists:delete', (_event, folderPath: string, playlistId: string) => runPlaylistOperation(async () => {
    const targetFolder = folderPath || (await readState()).lastLibraryFolder
    return deletePlaylistFromFolder(targetFolder!, playlistId)
  }))
  ipcMain.handle('playlists:restore-cloud', (event, folderPath: unknown, payload: unknown) => {
    if (!win || event.sender !== win.webContents) throw new Error('Geçersiz kitaplık isteği.')
    return runPlaylistOperation(() => restoreCloudPlaylists(folderPath, payload))
  })
  ipcMain.handle('library:export', async () => exportLibrary())
  ipcMain.handle('library:import-analyze', async () => analyzeImport())
  ipcMain.handle(
    'library:import-download',
    async (
      _event,
      missingTracks: ExportedTrack[],
      cookiesFromBrowser?: string | null,
      allowSearchForMissingUrl?: boolean,
    ) => downloadMissingTracks(missingTracks, cookiesFromBrowser, Boolean(allowSearchForMissingUrl)),
  )
  ipcMain.handle('yt-dlp:search', async (_event, request: SearchRequest) => searchWithYtDlp(request))
  ipcMain.handle('yt-dlp:update', async () => updateYtDlp())
  ipcMain.on('media:state', (event, state: MediaControlState) => {
    if (event.sender !== win?.webContents || !state || typeof state !== 'object') return
    if (typeof state.hasTrack !== 'boolean' || typeof state.isPlaying !== 'boolean') return
    taskbarMediaControls?.update({
      hasTrack: state.hasTrack,
      isPlaying: state.hasTrack && state.isPlaying,
      title: typeof state.title === 'string' ? state.title : undefined,
    })
  })
  ipcMain.handle('yt-dlp:download', async (_event, request: DownloadRequest) => {
    await updateState({
      lastDownloadFolder: normalizeDownloadFolder(request.downloadFolderPath),
    })

    return downloadWithYtDlp(request)
  })
}

if (isPrimaryInstance) {
  app.whenReady().then(() => {
    if (process.platform === 'win32') {
      app.setAppUserModelId(APP_ID)
    }

    registerIpcHandlers()
    createWindow()
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
    win = null
  }
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow()
  }
})
