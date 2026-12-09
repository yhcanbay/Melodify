import { useEffect, useMemo, useState } from 'react'
import { parseCloudPlaylist, reconcileCloudPlaylists, toCloudPlaylist, type CloudPlaylist } from './shared/cloudPlaylists'
import type { Playlist } from './shared/melodify'
import { projectUrl, supabase } from './supabaseClient'

function removalsKey(userId: string) {
  return `melodify.cloudPlaylists.removals:${projectUrl}:${userId}`
}

function readRemovals(userId: string): string[] {
  const ids: unknown = JSON.parse(localStorage.getItem(removalsKey(userId)) ?? '[]')
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !id.trim())) {
    throw new Error('Bekleyen çalma listesi silmeleri okunamadı.')
  }
  return ids
}

type ApplyCloudPlaylists = (folder: string, userId: string, playlists: CloudPlaylist[], signal: AbortSignal) => Promise<void>

export function useCloudPlaylists(
  userId: string | undefined,
  folder: string,
  playlists: Playlist[] | null,
  resolveTrack: Parameters<typeof toCloudPlaylist>[1],
  applyRemote: ApplyCloudPlaylists,
) {
  const backups = useMemo(
    () => playlists?.map((playlist) => toCloudPlaylist(playlist, resolveTrack)) ?? null,
    [playlists, resolveTrack],
  )
  return useCloudPlaylistSync(userId, backups, { folder, applyRemote })
}

export type CloudPlaylistRemovals = {
  pending(userId: string): Promise<string[]>
  acknowledge(userId: string, ids: string[]): Promise<void>
}

async function readCloudPlaylists(client: NonNullable<typeof supabase>, userId: string, signal: AbortSignal) {
  const list: CloudPlaylist[] = []
  let cursor = ''
  while (!signal.aborted) {
    const query = client.from('cloud_playlists').select('playlist_id,payload')
      .eq('user_id', userId).not('payload', 'is', null).order('playlist_id').limit(100).abortSignal(signal)
    const { data, error } = await (cursor ? query.gt('playlist_id', cursor) : query)
    if (error) throw error
    if (!data.length) return list
    list.push(...data.map(({ payload }) => parseCloudPlaylist(payload)))
    cursor = data[data.length - 1].playlist_id
  }
  signal.throwIfAborted()
  return list
}

type SyncState = {
  userId: string
  folder: string
  busy: boolean
  status: string
  error?: string
  remote?: CloudPlaylist[]
}

export function useCloudPlaylistSync(userId: string | undefined, backups: CloudPlaylist[] | null = null, {
  folder = '',
  applyRemote,
  outbox,
}: { folder?: string; applyRemote?: ApplyCloudPlaylists; outbox?: CloudPlaylistRemovals } = {}) {
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState<SyncState | null>(null)

  useEffect(() => {
    const client = supabase
    if (!client || !userId) return
    const controller = new AbortController()
    const { signal } = controller
    const scope = { userId, folder }
    const pending = () => outbox ? outbox.pending(userId) : readRemovals(userId)
    let busy = false

    const sync = async () => {
      if (signal.aborted || busy) return
      busy = true
      setState((current) => ({
        ...scope, busy: true, status: 'Çalma listeleri eşitleniyor…',
        remote: current?.userId === userId ? current.remote : undefined,
      }))
      try {
        const cloud = await readCloudPlaylists(client, userId, AbortSignal.any([signal, AbortSignal.timeout(30_000)]))
        signal.throwIfAborted()
        const removed = new Set(applyRemote ? await pending() : [])
        signal.throwIfAborted()
        const remote = cloud.filter(({ id }) => !removed.has(id))

        if (applyRemote) {
          const { restore, upload } = reconcileCloudPlaylists(backups ?? [], remote, removed)
          if (folder && backups && restore.length) await applyRemote(folder, userId, restore, signal)
          const ids = [...removed]
          for (let index = 0; index < ids.length; index += 100) {
            signal.throwIfAborted()
            const batch = ids.slice(index, index + 100)
            const { error } = await client.rpc('sync_cloud_playlists', {
              p_user_id: userId, p_playlists: [], p_removed_ids: batch,
            }).abortSignal(signal)
            if (error) throw error
            signal.throwIfAborted()
            if (outbox) await outbox.acknowledge(userId, batch)
            else localStorage.setItem(removalsKey(userId), JSON.stringify(readRemovals(userId).filter((id) => !batch.includes(id))))
          }

          if (folder && backups) {
            for (let index = 0; index < upload.length; index += 25) {
              signal.throwIfAborted()
              const { error } = await client.rpc('sync_cloud_playlists', {
                p_user_id: userId, p_playlists: upload.slice(index, index + 25), p_removed_ids: [],
              }).abortSignal(signal)
              if (error) throw error
            }
          }
        }

        if (!signal.aborted) setState({
          ...scope, remote, busy: false,
          status: applyRemote && folder ? 'Çalma listeleri eşitlendi.' : `${remote.length} bulut çalma listesi`,
        })
      } catch (error) {
        if (signal.aborted) return
        const code = (error as { code?: string } | null)?.code
        setState((current) => ({
          ...scope, busy: false, status: '', remote: current?.userId === userId ? current.remote : undefined,
          error: code === 'PGRST202' || code === 'PGRST205' || code === '42P01'
            ? 'Supabase’te bulut çalma listeleri SQL şemasını çalıştır.'
            : 'Çalma listeleri eşitlenemedi. Melodify yeniden deneyecek.',
        }))
      } finally {
        busy = false
      }
    }

    void sync()
    const retry = window.setInterval(sync, 60_000)
    window.addEventListener('online', sync)
    window.addEventListener('focus', sync)
    return () => {
      controller.abort()
      window.clearInterval(retry)
      window.removeEventListener('online', sync)
      window.removeEventListener('focus', sync)
    }
  }, [applyRemote, backups, folder, outbox, revision, userId])

  const refresh = () => setRevision((current) => current + 1)
  const remove = (id: string) => {
    if (!userId) return
    localStorage.setItem(removalsKey(userId), JSON.stringify([...new Set([...readRemovals(userId), id])]))
    refresh()
  }

  return { state: state && state.userId === userId && state.folder === folder ? state : null, remove, refresh }
}
