import { useEffect, useMemo, useState } from 'react'
import { parseCloudPlaylist, toCloudPlaylist, type CloudPlaylist } from './shared/cloudPlaylists'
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

export function useCloudPlaylists(
  userId: string | undefined,
  playlists: Playlist[] | null,
  resolveTrack: Parameters<typeof toCloudPlaylist>[1],
) {
  const backups = useMemo(
    () => playlists?.map((playlist) => toCloudPlaylist(playlist, resolveTrack)) ?? null,
    [playlists, resolveTrack],
  )
  return useCloudPlaylistSync(userId, backups)
}

export type CloudPlaylistRemovals = {
  pending(userId: string): Promise<string[]>
  acknowledge(userId: string, ids: string[]): Promise<void>
}

export function useCloudPlaylistSync(userId: string | undefined, backups: CloudPlaylist[] | null, outbox?: CloudPlaylistRemovals) {
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState<{ userId: string; status: string; error?: string } | null>(null)

  useEffect(() => {
    const client = supabase
    if (!client || !userId) return
    const controller = new AbortController()
    const { signal } = controller
    let busy = false
    let uploaded = false

    const sync = async () => {
      if (signal.aborted || busy) return
      busy = true
      try {
        const removed = outbox ? await outbox.pending(userId) : readRemovals(userId)
        if (signal.aborted) return
        if (uploaded && !removed.length) return
        setState({ userId, status: 'Çalma listeleri eşitleniyor…' })

        for (let index = 0; index < removed.length; index += 100) {
          if (signal.aborted) return
          const ids = removed.slice(index, index + 100)
          const { error } = await client.rpc('sync_cloud_playlists', {
            p_user_id: userId, p_playlists: [], p_removed_ids: ids,
          }).abortSignal(signal)
          if (error) throw error
          if (signal.aborted) return
          if (outbox) await outbox.acknowledge(userId, ids)
          else localStorage.setItem(removalsKey(userId), JSON.stringify(readRemovals(userId).filter((id) => !ids.includes(id))))
        }

        if (backups && !uploaded) {
          for (let index = 0; index < backups.length; index += 25) {
            if (signal.aborted) return
            const { error } = await client.rpc('sync_cloud_playlists', {
              p_user_id: userId, p_playlists: backups.slice(index, index + 25), p_removed_ids: [],
            }).abortSignal(signal)
            if (error) throw error
          }
        }

        uploaded = true
        if (!signal.aborted) setState({ userId, status: 'Çalma listeleri eşitlendi.' })
      } catch (error) {
        if (!signal.aborted) {
          setState({
            userId, status: '',
            error: (error as { code?: string } | null)?.code === 'PGRST202'
              ? 'Supabase’te bulut çalma listeleri SQL şemasını çalıştır.'
              : 'Çalma listeleri eşitlenemedi. Melodify yeniden deneyecek.',
          })
        }
      } finally {
        busy = false
      }
    }

    void sync()
    const retry = window.setInterval(sync, 60_000)
    window.addEventListener('online', sync)
    return () => {
      controller.abort()
      window.clearInterval(retry)
      window.removeEventListener('online', sync)
    }
  }, [backups, outbox, revision, userId])

  const remove = (id: string) => {
    if (!userId) return
    localStorage.setItem(removalsKey(userId), JSON.stringify([...new Set([...readRemovals(userId), id])]))
    setRevision((current) => current + 1)
  }

  const fetchPlaylists = async (): Promise<CloudPlaylist[]> => {
    if (!supabase || !userId) return []
    const signal = AbortSignal.timeout(30_000)
    const result: CloudPlaylist[] = []
    let cursor = ''
    while (!signal.aborted) {
      const query = supabase.from('cloud_playlists').select('playlist_id,payload')
        .eq('user_id', userId).order('playlist_id').limit(100).abortSignal(signal)
      if (cursor) query.gt('playlist_id', cursor)
      const { data, error } = await query
      if (error) throw error
      if (!data.length) break
      result.push(...data.map(({ payload }) => parseCloudPlaylist(payload)))
      cursor = data[data.length - 1].playlist_id
    }
    signal.throwIfAborted()
    const removed = new Set(outbox ? await outbox.pending(userId) : readRemovals(userId))
    return result.filter(({ id }) => !removed.has(id))
  }

  return { state: state?.userId === userId ? state : null, remove, fetchPlaylists }
}
