import type { useCloudLibrary } from '../useCloudLibrary'

export function CloudLibraryPanel({
  model, isSignedIn, hasFolder, busy, onSignIn, onRefresh, onRestore, onRemove,
}: {
  model: ReturnType<typeof useCloudLibrary>
  isSignedIn: boolean
  hasFolder: boolean
  busy: boolean
  onSignIn: () => void
  onRefresh: () => void
  onRestore: () => void
  onRemove: (videoId: string, title: string) => void
}) {
  return (
    <section className="settings-card listening-history-sync cloud-library" aria-label="Bulut kitaplığı">
      <div className="cloud-library-header">
        <div>
          <h2>Bulut kitaplığı</h2>
          {isSignedIn && model.status === 'ready' && (
            <p>{model.count} kayıtlı parça · Bu kitaplıkta {model.missing.length} eksik</p>
          )}
        </div>
        <div className="collection-actions">
          {isSignedIn ? (
            <>
              <button type="button" onClick={onRefresh} disabled={busy || model.status === 'syncing'}>
                Kitaplığı eşitle
              </button>
              <button type="button" onClick={onRestore}
                disabled={busy || !hasFolder || model.status !== 'ready' || model.missing.length === 0}>
                Eksikleri indir
              </button>
            </>
          ) : (
            <button type="button" onClick={onSignIn}>Bulut için giriş yap</button>
          )}
        </div>
      </div>
      {isSignedIn && model.status === 'syncing' && <p role="status">Kitaplık eşitleniyor…</p>}
      {isSignedIn && model.error && <p className="inline-error" role="alert">{model.error}</p>}
      {isSignedIn && !hasFolder && <p>İndirmek istediğin parçalar için önce bir yerel klasör seç.</p>}
      {isSignedIn && model.missing.length > 0 && (
        <details>
          <summary>Bu kitaplıkta eksik olan parçalar</summary>
          <ul className="listening-history-list cloud-library-list">
            {model.missing.map(({ video_id, title }) => (
              <li key={video_id}>
                <span>{title}</span>
                <button type="button" disabled={busy || model.status !== 'ready'} onClick={() => onRemove(video_id, title)}>
                  Buluttan kaldır
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
