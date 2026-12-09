import type { FormEvent } from 'react'
import { playlistVideoId } from '../shared/cloudPlaylists'
import { useListeningHistory } from '../shared/useListeningHistory'
import { useCloudPlaylistSync } from '../useCloudPlaylists'
import './BrowserCloudPlaylists.css'

export function BrowserCloudPlaylists() {
  const auth = useListeningHistory()
  const { state, refresh } = useCloudPlaylistSync(auth.user?.id)

  function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void auth.signIn(String(form.get('email') ?? ''), String(form.get('password') ?? ''))
  }

  return (
    <main className="browser-playlists">
      <header>
        <h1>Bulut çalma listeleri</h1>
        {auth.user && (
          <div className="browser-playlist-actions">
            <button type="button" disabled={state?.busy} onClick={refresh}>Yenile</button>
            <button type="button" disabled={auth.authBusy} onClick={() => { void auth.signOut() }}>Oturumu kapat</button>
          </div>
        )}
      </header>
      {!auth.cloudConfigured && <p>Bulut çalma listeleri için Supabase bağlantısı yapılandırılmalı.</p>}
      {auth.cloudConfigured && !auth.user && (
        <form onSubmit={signIn}>
          <label>E-posta<input name="email" type="email" autoComplete="username" required /></label>
          <label>Parola<input name="password" type="password" autoComplete="current-password" required /></label>
          <button type="submit" disabled={auth.authBusy}>Giriş yap</button>
        </form>
      )}
      {auth.authError && <p role="alert">{auth.authError}</p>}
      {auth.user && state?.status && <p role="status">{state.status}</p>}
      {auth.user && state?.error && <p role="alert">{state.error}</p>}
      {auth.user && state?.remote?.map((playlist) => (
        <details key={playlist.id}>
          <summary><strong>{playlist.name}</strong><span>{playlist.tracks.length} parça</span></summary>
          {playlist.description && <p>{playlist.description}</p>}
          <ol>
            {playlist.tracks.map((track, index) => {
              const videoId = playlistVideoId(track)
              const title = track.title || track.fileName || 'Bilinmeyen parça'
              return (
                <li key={index}>
                  {videoId ? <a href={`https://www.youtube.com/watch?v=${videoId}`} target="_blank" rel="noreferrer">{title}</a> : title}
                </li>
              )
            })}
          </ol>
        </details>
      ))}
    </main>
  )
}
