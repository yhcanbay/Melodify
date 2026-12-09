import type { ExportedTrack } from '../../../../src/shared/melodify'
import type { MobileTrack } from '../../../../src/shared/mobile'
import { mobilePlatform } from '../../platform'

const videoIdPattern = /^[a-z\d_-]{11}$/i
const youtubeHosts = new Set(['www.youtube.com', 'youtube.com', 'm.youtube.com', 'music.youtube.com'])
export const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`

export function youtubeIdFromUrl(value: unknown) {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) return null
    const [, section, item] = url.pathname.split('/')
    const id = url.hostname === 'youtu.be' ? section : youtubeHosts.has(url.hostname)
      ? section === 'watch' && url.searchParams.getAll('v').length === 1 ? url.searchParams.get('v')
        : ['shorts', 'live', 'embed', 'v'].includes(section) ? item : null
      : null
    return id && videoIdPattern.test(id) ? id : null
  } catch { return null }
}

export function parseExport(value: unknown): ExportedTrack[] {
  const input = value as { version?: unknown; tracks?: unknown } | null
  if (input?.version !== '1.0' || !Array.isArray(input.tracks) || input.tracks.length > 10000) {
    throw new Error('Kitaplık dosyası 1.0 biçiminde ve en fazla 10.000 parçalı olmalı.')
  }
  return input.tracks.map((entry) => {
    if (!entry || typeof entry.title !== 'string' || typeof entry.fileName !== 'string') {
      throw new Error('Kitaplık dosyasında geçersiz parça var.')
    }
    const fileName = entry.fileName.split(/[/\\]/).pop() ?? ''
    const title = entry.title.trim() || fileName || 'Başlıksız parça'
    const youtubeId = youtubeIdFromUrl(entry.webpageUrl) ??
      (typeof entry.youtubeId === 'string' && videoIdPattern.test(entry.youtubeId) ? entry.youtubeId : null) ??
      fileName.match(/\[([A-Za-z0-9_-]{11})\]\.[^.]+$/)?.[1] ?? null
    return { title, fileName, youtubeId, webpageUrl: youtubeId ? watchUrl(youtubeId) : null, extension: fileName.split('.').pop() ?? 'mp3' }
  })
}

export function missingTracks(tracks: ExportedTrack[], library: MobileTrack[]) {
  const available = library.filter((track) => track.access === 'available')
  const ids = new Set(available.map((track) => track.youtubeId))
  const names = new Set(available.map((track) => track.fileName.toLowerCase()))
  return tracks.filter((track) => track.youtubeId ? !ids.has(track.youtubeId) : !names.has(track.fileName.toLowerCase()))
}

let restoring = false
export async function restoreLibraryTracks(tracks: ExportedTrack[], folderId: string, options: {
  searchMissing?: boolean; signal?: AbortSignal; onProgress?: (status: string) => void
} = {}) {
  if (restoring) throw new Error('Kitaplığa aktarma zaten sürüyor.')
  restoring = true
  let saved = 0
  let skipped = 0
  let failed = 0
  let firstError = ''
  const attempted = new Set<string>()
  const { signal, onProgress } = options
  try {
    signal?.throwIfAborted()
    const initial = await mobilePlatform.library.scan()
    if (initial.folder?.id !== folderId || initial.folder.access !== 'granted') throw new Error('Kitaplık klasörüne erişilemiyor.')
    const missing = missingTracks(tracks, initial.tracks)
    skipped = tracks.length - missing.length
    for (const [index, track] of missing.entries()) {
      signal?.throwIfAborted()
      const current = await mobilePlatform.library.getSnapshot()
      if (current.folder?.id !== folderId || current.folder.access !== 'granted') throw new Error('Aktarma sırasında kitaplık klasörü değişti.')
      onProgress?.(`${index + 1} / ${missing.length} · ${track.title}`)
      try {
        let url = track.youtubeId ? watchUrl(track.youtubeId) : null
        if (!url && options.searchMissing) {
          const query = Array.from(track.title, (character) =>
            character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127 ? ' ' : character).join('').slice(0, 200)
          const known = await mobilePlatform.downloads.search({ query, limit: 1 })
          const found = youtubeIdFromUrl(known.results[0]?.webpageUrl)
          if (found) url = watchUrl(found)
        }
        signal?.throwIfAborted()
        if (!url || attempted.has(url)) { skipped++; continue }
        const { jobId } = await mobilePlatform.downloads.enqueue({ sourceUrl: url, targetFolderId: folderId, libraryTarget: true })
        try {
          for (;;) {
            signal?.throwIfAborted()
            const { jobs } = await mobilePlatform.downloads.getSnapshot()
            const job = jobs.find((item) => item.id === jobId)
            if (!job) throw new Error('İndirme kaydı bulunamadı.')
            if (job.stage === 'completed') { saved++; attempted.add(url); break }
            if (job.stage === 'canceled') return { saved, skipped, failed, firstError, canceled: true }
            if (job.stage === 'failed' || job.stage === 'interrupted') throw new Error(job.error ?? 'İndirme tamamlanamadı.')
            await new Promise((resolve) => setTimeout(resolve, 400))
          }
        } catch (error) {
          if (signal?.aborted) await mobilePlatform.downloads.cancel({ jobId }).catch(() => {})
          throw error
        }
      } catch (error) {
        if (signal?.aborted) throw error
        failed++
        firstError ||= error instanceof Error ? error.message : 'İndirme tamamlanamadı.'
      }
    }
    return { saved, skipped, failed, firstError, canceled: false }
  } finally {
    try {
      if (saved && (await mobilePlatform.library.getSnapshot()).folder?.id === folderId) await mobilePlatform.library.scan()
    } finally { restoring = false }
  }
}
