import { useState } from 'react'
import type { MobileFolder } from '../../../../src/shared/mobile'
import { mobilePlatform } from '../../platform'
import { describePlatformError } from '../../platform/errors'
import { parseExport, restoreLibraryTracks } from './libraryTransfer'

export function TransferSettings({ folder, busy, engineReady }: { folder: MobileFolder | null; busy: boolean; engineReady: boolean }) {
  const [pending, setPending] = useState(false)
  const [searchMissing, setSearchMissing] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const disabled = pending || busy || folder?.access !== 'granted'

  async function transfer(importing: boolean) {
    if (!folder) return
    setPending(true)
    setError('')
    setStatus('')
    try {
      if (importing) {
        const result = await mobilePlatform.settings.pickLibraryImport()
        if (result.canceled) return
        const report = await restoreLibraryTracks(parseExport(result.library), folder.id, { searchMissing, onProgress: setStatus })
        setStatus(`${report.saved} indirildi · ${report.skipped} atlandı · ${report.failed} başarısız${report.canceled ? ' · İptal edildi' : ''}`)
        setError(report.firstError)
      } else {
        const result = await mobilePlatform.settings.exportLibrary()
        if (!result.canceled) setStatus(`${result.trackCount} parça dışa aktarıldı.`)
      }
    } catch (failure) { setError(describePlatformError(failure)) }
    finally { setPending(false) }
  }

  return (
    <section className="mobile-settings-card" aria-labelledby="transfer-title">
      <h2 id="transfer-title">Kitaplığını taşı</h2>
      {mobilePlatform.kind === 'android' && (
        <>
          <label><span><input type="checkbox" checked={searchMissing} disabled={disabled} onChange={(event) => setSearchMissing(event.target.checked)} /> Bağlantısı olmayan parçaları adla ara</span></label>
          <div className="mobile-button-row">
            <button className="mobile-action-button" disabled={disabled} onClick={() => { void transfer(false) }}>JSON dışa aktar</button>
            <button className="mobile-action-button" disabled={disabled || !engineReady} onClick={() => { void transfer(true) }}>JSON içe aktar</button>
          </div>
        </>
      )}
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
