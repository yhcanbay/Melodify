import { useEffect, useMemo, useRef, useState } from 'react'
import type { MobileSnapshot } from '../../../../src/shared/mobile'
import { useListeningHistory } from '../../../../src/shared/useListeningHistory'
import { useCloudLibrary } from '../../../../src/useCloudLibrary'
import { mobilePlatform } from '../../platform'
import { describePlatformError } from '../../platform/errors'
import { mobileHistoryStorage } from '../../platform/history'
import { isDownloadActive } from '../downloads/downloadLabels'
import { restoreLibraryTracks, watchUrl, youtubeIdFromUrl } from '../transfer/libraryTransfer'

export function useMobileCloud(snapshot: MobileSnapshot | null) {
  const history = useListeningHistory(mobileHistoryStorage, mobilePlatform.kind === 'android')
  const userId = history.user?.id
  const folder = snapshot?.library.folder
  const downloadFolder = snapshot?.settings.downloadFolder
  const catalog = JSON.stringify(folder?.access === 'granted' ? (snapshot?.library.tracks ?? [])
    .filter((track) => track.access === 'available' && track.youtubeId)
    .map(({ title, youtubeId }) => ({ title, youtubeId })) : [])
  const localTracks = useMemo(() => JSON.parse(catalog) as { title: string; youtubeId: string }[], [catalog])
  const library = useCloudLibrary(userId, localTracks)
  const { readd } = library
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const restoreController = useRef<AbortController | null>(null)
  const pendingDownloads = useRef(new Map<string, { userId: string; folderId: string }>())

  useEffect(() => {
    for (const job of snapshot?.downloads.jobs ?? []) {
      const libraryDestination = folder?.access === 'granted' && (job.targetFolderId === folder.id ||
        (job.targetFolderId === downloadFolder?.id && downloadFolder.treeUri === folder.treeUri))
      if (isDownloadActive(job) && userId && libraryDestination && !pendingDownloads.current.has(job.id)) {
        pendingDownloads.current.set(job.id, { userId, folderId: folder.id })
      } else if (!isDownloadActive(job)) {
        const owner = pendingDownloads.current.get(job.id)
        pendingDownloads.current.delete(job.id)
        if (owner && owner.userId === userId && owner.folderId === folder?.id && job.stage === 'completed') {
          const id = youtubeIdFromUrl(job.sourceUrl)
          if (id) {
            try { readd(id, job.title) }
            catch { setError('İndirilen parça için bulut isteği kaydedilemedi.') }
          }
          // Bulk restore refreshes the index after its last item.
          if (!restoreController.current && !snapshot?.library.scanning) {
            void mobilePlatform.library.scan().catch(() => setError('İndirilen parçadan sonra kitaplık yenilenemedi.'))
          }
        }
      }
    }
  }, [snapshot?.downloads.jobs, snapshot?.library.scanning, userId, folder, downloadFolder, readd])

  useEffect(() => {
    setStatus('')
    setError('')
    return () => restoreController.current?.abort()
  }, [userId, folder?.id])

  async function refresh() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (folder) await mobilePlatform.library.scan()
      library.refresh()
    } catch (cause) { setError(describePlatformError(cause)) }
    finally { setBusy(false) }
  }

  async function restore() {
    if (!userId || !folder || busy || restoreController.current) return
    const controller = new AbortController()
    restoreController.current = controller
    setBusy(true)
    setError('')
    setStatus('Bulut kitaplığı okunuyor…')
    try {
      const tracks = (await library.loadRestorable()).map(({ video_id, title }) => ({
        title, fileName: `${title}.mp3`, extension: 'mp3', youtubeId: video_id, webpageUrl: watchUrl(video_id),
      }))
      const report = await restoreLibraryTracks(tracks, folder.id, { onProgress: setStatus, signal: controller.signal })
      setStatus(`${report.saved} indirildi · ${report.skipped} atlandı · ${report.failed} başarısız${report.canceled ? ' · İptal edildi' : ''}`)
      setError(report.firstError)
    } catch (cause) { if (!controller.signal.aborted) setError(describePlatformError(cause)) }
    finally {
      restoreController.current = null
      setBusy(false)
    }
  }

  function remove(videoId: string) {
    try { library.remove(videoId) }
    catch { setError('Buluttan kaldırma isteği kaydedilemedi.') }
  }

  return {
    history, library, busy, status, error, restore, refresh, remove,
    canRestore: folder?.access === 'granted' && snapshot?.downloads.engineReady === true,
  }
}
