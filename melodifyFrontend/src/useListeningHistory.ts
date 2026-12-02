import { useEffect, useRef, useState } from 'react'
import type { ListeningAccount, ListeningHistorySnapshot } from './shared/melodify'
import { cloudConfigError, projectUrl, supabase } from './supabaseClient'

export function useListeningHistory() {
  const [history, setHistory] = useState<ListeningHistorySnapshot | null>(null)
  const [localError, setLocalError] = useState('')
  const [user, setUser] = useState<{ id: string; email?: string } | null>(null)
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState('')
  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle')
  const syncRef = useRef<(() => Promise<void>) | null>(null)
  const userId = user?.id

  useEffect(() => {
    let active = true
    void window.melodifyApi.loadListeningHistory().then((snapshot) => {
      if (active) setHistory((current) => current ?? snapshot)
    }).catch(() => {
      if (active) setLocalError('Yerel dinleme geçmişi okunamadı.')
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!supabase) return
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session ? { id: session.user.id, email: session.user.email } : null)
    })
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    const client = supabase
    if (!client || !userId) {
      setSyncState('idle')
      return
    }

    const account: ListeningAccount = { projectUrl, userId }
    const controller = new AbortController()
    const { signal } = controller
    let syncing = false

    const sync = async () => {
      if (syncing || signal.aborted) return

      syncing = true
      setSyncState('syncing')
      try {
        while (!signal.aborted) {
          const batch = await window.melodifyApi.getPendingListeningEvents(account)
          if (signal.aborted || batch.length === 0) break

          const { error } = await client.from('listening_events').upsert(
            batch.map(({ id, videoUrl, playedAt }) => ({
              id, user_id: userId, video_url: videoUrl, played_at: playedAt,
            })),
            { onConflict: 'user_id,id', ignoreDuplicates: true },
          ).abortSignal(signal)
          if (error) throw error

          await window.melodifyApi.markListeningEventsSynced(account, batch.map(({ id }) => id))
        }
        if (!signal.aborted) setSyncState('synced')
      } catch {
        if (!signal.aborted) setSyncState('error')
      } finally {
        syncing = false
      }
    }

    syncRef.current = sync
    void sync()
    const retry = window.setInterval(sync, 60_000)
    window.addEventListener('online', sync)
    return () => {
      controller.abort()
      syncRef.current = null
      window.clearInterval(retry)
      window.removeEventListener('online', sync)
    }
  }, [userId])

  const record = async (videoUrl: string) => {
    try {
      const account = userId ? { projectUrl, userId } : undefined
      const snapshot = await window.melodifyApi.recordListeningEvent(videoUrl, account)
      setHistory((current) => current && current.total > snapshot.total ? current : snapshot)
      setLocalError('')
      void syncRef.current?.()
    } catch {
      setLocalError('Dinleme kaydı bu cihaza yazılamadı.')
    }
  }

  const signIn = async (email: string, password: string) => {
    if (!supabase) return
    setAuthBusy(true)
    setAuthError('')
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (error) throw error
    } catch {
      setAuthError('Giriş yapılamadı. Hesap bilgilerini ve Supabase bağlantısını kontrol et.')
    } finally {
      setAuthBusy(false)
    }
  }

  const signOut = async () => {
    if (!supabase) return
    setAuthBusy(true)
    setAuthError('')
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) throw error
    } catch {
      setAuthError('Oturum kapatılamadı. Bağlantını kontrol edip tekrar dene.')
    } finally {
      setAuthBusy(false)
    }
  }

  return {
    history, localError, record, user, signIn, signOut, authBusy, authError, syncState,
    syncNow: () => syncRef.current?.(),
    cloudConfigured: Boolean(supabase),
    cloudConfigError,
  }
}
