import { useEffect, useRef, useState } from 'react'
import type { ListeningAccount, ListeningEvent, ListeningHistorySnapshot } from './melodify'
import { cloudConfigError, projectUrl, supabase } from '../supabaseClient'

export type ListeningStorage = {
  loadListeningHistory(): Promise<ListeningHistorySnapshot>
  recordListeningEvent?(videoUrl: string, account?: ListeningAccount): Promise<ListeningHistorySnapshot>
  getPendingListeningEvents(account: ListeningAccount): Promise<ListeningEvent[]>
  markListeningEventsSynced(account: ListeningAccount, ids: string[]): Promise<void>
  setAccount?(account: ListeningAccount | null): Promise<void>
  subscribe?(listener: () => void): () => void
}

export function useListeningHistory(storage?: ListeningStorage, enabled = true) {
  const [history, setHistory] = useState<ListeningHistorySnapshot | null>(null)
  const [localError, setLocalError] = useState('')
  const [user, setUser] = useState<{ id: string; email?: string } | null>(null)
  const [boundUserId, setBoundUserId] = useState<string | undefined>()
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState('')
  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle')
  const syncRef = useRef<(() => Promise<void>) | null>(null)
  const userId = user?.id

  useEffect(() => {
    if (!enabled || !storage) return
    let active = true
    const refresh = () => {
      void storage.loadListeningHistory().then((snapshot) => {
        if (!active) return
        setHistory((current) => current && current.total > snapshot.total ? current : snapshot)
        setLocalError('')
        void syncRef.current?.()
      }).catch(() => {
        if (active) setLocalError('Yerel dinleme geçmişi okunamadı.')
      })
    }
    const unsubscribe = storage.subscribe?.(refresh)
    refresh()
    return () => { active = false; unsubscribe?.() }
  }, [enabled, storage])

  useEffect(() => {
    if (!enabled || !supabase) return
    let revision = 0
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const current = ++revision
      const id = session?.user.id
      void storage?.setAccount?.(id ? { projectUrl, userId: id } : null)
        .then(() => { if (revision === current) setBoundUserId(id) })
        .catch(() => { if (revision === current) setLocalError('Dinleme hesabı bu cihaza kaydedilemedi.') })
      setUser(session ? { id: session.user.id, email: session.user.email } : null)
    })
    return () => { revision++; subscription.unsubscribe() }
  }, [enabled, storage])

  const accountReady = !!userId && (!storage?.setAccount || boundUserId === userId)

  useEffect(() => {
    const client = supabase
    if (!enabled || !client || !storage || !userId || !accountReady) {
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
          const batch = await storage.getPendingListeningEvents(account)
          if (signal.aborted || batch.length === 0) break

          const { error } = await client.from('listening_events').upsert(
            batch.map(({ id, videoUrl, playedAt }) => ({
              id, user_id: userId, video_url: videoUrl, played_at: playedAt,
            })),
            { onConflict: 'user_id,id', ignoreDuplicates: true },
          ).abortSignal(signal)
          if (error) throw error

          await storage.markListeningEventsSynced(account, batch.map(({ id }) => id))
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
  }, [accountReady, enabled, storage, userId])

  const record = async (videoUrl: string) => {
    if (!storage?.recordListeningEvent) return
    try {
      const account = userId ? { projectUrl, userId } : undefined
      const snapshot = await storage.recordListeningEvent(videoUrl, account)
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
    history, localError, record, user, accountReady, signIn, signOut, authBusy, authError, syncState,
    syncNow: () => syncRef.current?.(),
    cloudConfigured: enabled && Boolean(supabase),
    cloudConfigError: enabled && cloudConfigError,
  }
}
