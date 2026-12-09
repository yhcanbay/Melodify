import { useState } from 'react'
import type { FormEvent } from 'react'
import type { useMobileCloud } from './useMobileCloud'
import { MobileDialog } from '../../components/MobileDialog'

const dates = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })
const syncStatus = {
  idle: 'Eşitleme bekleniyor.', syncing: 'Dinlemeler gönderiliyor…',
  synced: 'Bekleyen dinleme kaydı yok.', error: 'Kayıtlar cihazda. Eşitleme yeniden denenecek.',
}

export function CloudSettings({ cloud, downloadBusy }: { cloud: ReturnType<typeof useMobileCloud>; downloadBusy: boolean }) {
  const { history, library } = cloud
  const [confirm, setConfirm] = useState<{ video_id: string; title: string; userId: string } | null>(null)
  const [visibleMissing, setVisibleMissing] = useState(25)
  const busy = downloadBusy || cloud.busy
  function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void history.signIn(String(form.get('email') ?? ''), String(form.get('password') ?? ''))
  }
  return (
    <>
      <details className="mobile-settings-card" id="mobile-account">
        <summary>Hesap ve dinleme geçmişi</summary>
        {history.cloudConfigured ? history.user ? (
          <>
            <p>{history.user.email}</p>
            <p role="status">{syncStatus[history.syncState]}</p>
            <div className="mobile-button-row">
              <button className="mobile-action-button" disabled={history.syncState === 'syncing' || history.authBusy} onClick={() => { void history.syncNow() }}>Şimdi eşitle</button>
              <button className="mobile-action-button" disabled={history.authBusy} onClick={() => { void history.signOut() }}>Oturumu kapat</button>
            </div>
          </>
        ) : (
          <form className="mobile-form" onSubmit={signIn}>
            <p>Giriş yaptığında YouTube bağlantılı parçalar, çalma listeleri ve hesaba bağlanmamış dinlemeler eşitlenir.</p>
            <label>E-posta<input name="email" type="email" autoComplete="username" required /></label>
            <label>Parola<input name="password" type="password" autoComplete="current-password" required /></label>
            <button type="submit" className="mobile-action-button" disabled={history.authBusy}>Giriş yap ve eşitle</button>
          </form>
        ) : <p>{history.cloudConfigError ? 'Supabase proje adresini ve yayımlanabilir anahtarı kontrol et.' : 'Dinleme geçmişi bu cihazda saklanıyor.'}</p>}
        {history.authError && <p role="alert">{history.authError}</p>}
        {history.localError && <p role="alert">{history.localError}</p>}
        {history.history && (
          <>
            <p>{history.history.total} dinleme kaydı</p>
            <ul className="mobile-cloud-tracks">
              {history.history.recent.map((entry) => <li key={entry.id}><span>{entry.videoUrl}</span><time dateTime={entry.playedAt}>{dates.format(new Date(entry.playedAt))}</time></li>)}
            </ul>
          </>
        )}
      </details>
      {history.user && (
        <details className="mobile-settings-card">
          <summary>Bulut kitaplığı</summary>
          {library.status === 'ready' && <p>{library.count} kayıtlı parça · Bu kitaplıkta {library.missing.length} eksik</p>}
          {library.status === 'syncing' && <p role="status">Kitaplık eşitleniyor…</p>}
          {cloud.status && <p role="status">{cloud.status}</p>}
          {(cloud.error || library.error) && <p role="alert">{cloud.error || library.error}</p>}
          <div className="mobile-button-row">
            <button className="mobile-action-button" disabled={busy || library.status === 'syncing'} onClick={() => { void cloud.refresh() }}>Kitaplığı eşitle</button>
            <button className="mobile-action-button" disabled={busy || !cloud.canRestore || library.status !== 'ready' || !library.missing.length} onClick={() => { void cloud.restore() }}>Eksikleri indir</button>
          </div>
          {library.missing.length > 0 && (
            <details>
              <summary>Bu kitaplıkta eksik parçalar</summary>
              <ul className="mobile-cloud-tracks">
                {library.missing.slice(0, visibleMissing).map((track) => (
                  <li key={track.video_id}><span>{track.title}</span><button className="mobile-action-button" disabled={busy || library.status !== 'ready'} onClick={() => {
                    if (history.user) setConfirm({ ...track, userId: history.user.id })
                  }}>Buluttan kaldır</button></li>
                ))}
              </ul>
              {visibleMissing < library.missing.length && <button className="mobile-action-button" onClick={() => setVisibleMissing((count) => count + 25)}>Daha fazla göster</button>}
            </details>
          )}
        </details>
      )}
      {confirm && history.user?.id === confirm.userId && (
        <MobileDialog title="Parça buluttan kaldırılsın mı?" busy={false} onCancel={() => setConfirm(null)}>
          <p>“{confirm.title}” bulut kitaplığından kaldırılacak. Cihazlardaki dosyalar korunur.</p>
          <button className="mobile-action-button" onClick={() => { cloud.remove(confirm.video_id); setConfirm(null) }}>Buluttan kaldır</button>
        </MobileDialog>
      )}
    </>
  )
}
