import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { applyAppearance, readAppearance, saveAppearance } from '../../../src/shared/appearance'
import { MobileIcon } from '../components/MobileIcon'
import { MiniPlayer } from '../features/player/MiniPlayer'
import { mobilePlatform } from '../platform'
import { describePlatformError } from '../platform/errors'
import { manageSubscriptions } from '../platform/subscriptions'
import { initialNavigation, MOBILE_TABS, reduceNavigation } from './navigation'
import { MobileScreen } from './MobileScreen'
import { useMobileSnapshot } from './useMobileSnapshot'
import { useMobileCloud } from '../features/cloud/useMobileCloud'
import { useMobilePlaylists } from '../features/playlists/useMobilePlaylists'

const screenTitles = {
  library: 'Kitaplığın',
  downloads: 'Ara ve indir',
  playlists: 'Listelerin',
  queue: 'Çalma sırası',
  player: 'Şimdi çalıyor',
  settings: 'Ayarlar',
}

export function MobileApp() {
  const [navigation, navigate] = useReducer(reduceNavigation, initialNavigation)
  const [appearance, setAppearance] = useState(readAppearance)
  const [backError, setBackError] = useState<string | null>(null)
  const { snapshot, phase, error, subscriptionError, refresh, connectionAttempt } = useMobileSnapshot(mobilePlatform)
  const cloud = useMobileCloud(snapshot)
  const cloudPlaylists = useMobilePlaylists(cloud.history.user?.id, snapshot, cloud.history.accountReady)
  const contentRef = useRef<HTMLElement>(null)

  const goBack = useCallback(() => {
    const dialog = document.querySelector<HTMLDialogElement>('dialog[open]')
    if (dialog) {
      dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
      return
    }
    navigate({ type: 'back' })
  }, [])

  useLayoutEffect(() => {
    applyAppearance(appearance)
    saveAppearance(appearance)
  }, [appearance])

  useEffect(() => {
    contentRef.current?.focus()
    contentRef.current?.scrollTo?.(0, 0)
  }, [navigation])

  useEffect(() => {
    if (mobilePlatform.kind !== 'android') return
    let active = true
    setBackError(null)
    const unsubscribe = manageSubscriptions([
      mobilePlatform.settings.addListener('backRequested', goBack),
    ], (cause) => { if (active) setBackError(describePlatformError(cause)) })
    return () => {
      active = false
      unsubscribe()
    }
  }, [connectionAttempt, goBack])

  useEffect(() => {
    if (mobilePlatform.kind !== 'android') return
    const updateBackNavigation = () => {
      const enabled = navigation.overlay !== null || navigation.tab !== 'library' || !!document.querySelector('dialog[open]')
      void mobilePlatform.settings.setBackNavigation({ enabled }).catch((cause) => setBackError(describePlatformError(cause)))
    }
    updateBackNavigation()
    window.addEventListener('mobile-dialog-change', updateBackNavigation)
    return () => window.removeEventListener('mobile-dialog-change', updateBackNavigation)
  }, [navigation, connectionAttempt])

  const screen = navigation.overlay ?? navigation.tab
  let title = screenTitles[screen]
  if (screen === 'playlists' && navigation.playlistId && snapshot?.playlists.availability.state === 'available') {
    title = snapshot.playlists.playlists.find((playlist) => playlist.id === navigation.playlistId)?.name ?? 'Liste bulunamadı'
  }

  return (
    <div className="mobile-shell">
      <div className="mobile-ambient" aria-hidden="true" />
      <main className="mobile-content" data-screen={screen} ref={contentRef} tabIndex={-1} aria-labelledby="mobile-screen-title">
        <header className="mobile-screen-header">
          {(navigation.overlay || navigation.playlistId) && (
            <button type="button" className="mobile-icon-button" aria-label="Geri" onClick={goBack}>
              <MobileIcon name={screen === 'player' ? 'down' : 'back'} />
            </button>
          )}
          <h1 id="mobile-screen-title" title={title}>{title}</h1>
          {!navigation.overlay && (
            <button type="button" className="mobile-icon-button" aria-label="Ayarları aç" onClick={() => navigate({ type: 'openSettings' })}>
              <MobileIcon name="settings" />
            </button>
          )}
        </header>
        {mobilePlatform.kind === 'web' && (
          <p className="mobile-preview-note">Tarayıcı önizlemesi · Cihaz özellikleri Android uygulamasında açılır.</p>
        )}
        {(error || subscriptionError || backError) && (
          <div className="mobile-error" role="alert">
            <p>{error ?? subscriptionError ?? backError}</p>
            <button type="button" onClick={refresh}>Tekrar dene</button>
          </div>
        )}
        {!snapshot && phase === 'loading' && <p role="status" className="mobile-loading">Melodify hazırlanıyor…</p>}
        {snapshot && (
          <MobileScreen
            navigation={navigation}
            snapshot={snapshot}
            cloud={cloud}
            cloudPlaylists={cloudPlaylists}
            appearance={appearance}
            onAppearanceChange={setAppearance}
            onRefresh={refresh}
            onOpenPlaylist={(playlistId) => navigate({ type: 'openPlaylist', playlistId })}
            onOpenSettings={() => navigate({ type: 'openSettings' })}
            onOpenQueue={() => navigate({ type: 'selectTab', tab: 'queue' })}
          />
        )}
      </main>
      {screen !== 'player' && <footer className="mobile-footer">
        {snapshot && <MiniPlayer snapshot={snapshot.playback} onOpen={() => navigate({ type: 'openPlayer' })} />}
        <nav className="mobile-tabs" aria-label="Ana gezinme">
          {MOBILE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-current={navigation.tab === tab.id && !navigation.overlay ? 'page' : undefined}
              onClick={() => navigate({ type: 'selectTab', tab: tab.id })}
            >
              <MobileIcon name={tab.icon} />
              <span>{tab.label}</span>
            </button>
          ))}
        </nav>
      </footer>}
    </div>
  )
}
