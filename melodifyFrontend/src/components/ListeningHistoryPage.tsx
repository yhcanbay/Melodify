import type { FormEvent } from 'react'
import type { useListeningHistory } from '../useListeningHistory'

const dateTime = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })

const syncMessages = {
  idle: 'Eşitleme bekleniyor.',
  syncing: 'Kayıtlar gönderiliyor…',
  synced: 'Gönderilmeyi bekleyen kayıt yok.',
  error: 'Eşitleme tamamlanamadı. Kayıtlar bu cihazda saklanıyor.',
}

export function ListeningHistoryPage({ model }: { model: ReturnType<typeof useListeningHistory> }) {
  const { history, localError, user, authBusy, authError, cloudConfigured, cloudConfigError, syncState } = model

  const handleSignIn = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void model.signIn(String(form.get('email') ?? ''), String(form.get('password') ?? ''))
  }

  return (
    <section className="listening-history-page">
      <div className="section-head page-head">
        <div>
          <h1>Dinleme geçmişi</h1>
          <p className="page-description">
            {history ? `Bu cihazda ${history.total} dinleme kaydı.` : 'Bu cihazdaki kayıtlar'}
          </p>
        </div>
      </div>

      <div className="settings-card listening-history-sync">
        <h2>Supabase eşitleme</h2>
        {cloudConfigured ? user ? (
          <>
            <p>{user.email}</p>
            <p role="status">{syncMessages[syncState]}</p>
            <div className="listening-history-actions">
              <button type="button" onClick={model.syncNow} disabled={syncState === 'syncing' || authBusy}>
                Şimdi eşitle
              </button>
              <button type="button" onClick={model.signOut} disabled={authBusy}>Oturumu kapat</button>
            </div>
          </>
        ) : (
          <>
            <p>Giriş yaptığında kitaplığındaki YouTube bağlantılı parçalar, çalma listelerin ve hesaba bağlanmamış dinleme kayıtların hesabına gönderilir.</p>
            <form className="listening-sign-in" onSubmit={handleSignIn}>
              <label>E-posta<input name="email" type="email" autoComplete="username" required /></label>
              <label>Parola<input name="password" type="password" autoComplete="current-password" required /></label>
              <button type="submit" className="spotify-primary" disabled={authBusy}>Giriş yap ve eşitle</button>
            </form>
          </>
        ) : (
          <p>{cloudConfigError ? 'Supabase proje adresini ve yayımlanabilir anahtarı kontrol et.' : 'Geçmiş bu cihazda saklanıyor.'}</p>
        )}
        {authError && <p className="inline-error" role="alert">{authError}</p>}
      </div>
      {localError && <p className="inline-error" role="alert">{localError}</p>}
      {history && history.recent.length === 0 && <p>YouTube bağlantılı bir parça çaldığında burada görünür.</p>}
      {history && history.recent.length > 0 && (
        <>
          <h2>Son dinlemeler</h2>
          <ul className="listening-history-list">
            {history.recent.map((entry) => (
              <li key={entry.id}>
                <span>{entry.videoUrl}</span>
                <time dateTime={entry.playedAt}>{dateTime.format(new Date(entry.playedAt))}</time>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
