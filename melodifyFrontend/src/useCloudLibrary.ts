import { useEffect, useMemo, useState } from 'react'
import type { MusicTrack } from './shared/melodify'
import { projectUrl, supabase } from './supabaseClient'

const BATCH_SIZE = 200
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

type CloudTrack = { video_id: string; title: string }
type Changes = Record<string, string | null>

function getTitle(title: string) {
  return Array.from(title.trim().replace(/\0/g, '') || 'Başlıksız parça').slice(0, 512).join('')
}

function getChangesKey(userId: string) {
  return `melodify.cloudLibrary.changes:${projectUrl}:${userId}`
}

function readChanges(userId: string): Changes {
  const raw = localStorage.getItem(getChangesKey(userId))
  if (!raw) return {}
  const changes = JSON.parse(raw) as Changes
  if (!changes || typeof changes !== 'object' || Object.entries(changes).some(([id, title]) =>
    !VIDEO_ID.test(id) || (title !== null && typeof title !== 'string'),
  )) throw new Error('Bekleyen bulut değişiklikleri okunamadı.')
  return changes
}

function writeChanges(userId: string, changes: Changes) {
  localStorage.setItem(getChangesKey(userId), JSON.stringify(changes))
}

async function listCloudTracks(userId: string, signal: AbortSignal): Promise<CloudTrack[]> {
  if (!supabase) return []

  const tracks: CloudTrack[] = []
  let lastId = ''
  while (!signal.aborted) {
    const query = supabase.from('library_tracks').select('video_id,title')
      .eq('user_id', userId).order('video_id').limit(BATCH_SIZE).abortSignal(signal)
    if (lastId) query.gt('video_id', lastId)
    const { data, error } = await query
    if (error) throw error
    tracks.push(...data)
    if (data.length < BATCH_SIZE) return tracks
    lastId = data[data.length - 1].video_id
  }
  signal.throwIfAborted()
  return tracks
}

type CloudState = {
  userId: string
  tracks: CloudTrack[]
  status: 'syncing' | 'ready' | 'error'
  error?: string
}

export function useCloudLibrary(userId: string | undefined, libraryTracks: MusicTrack[]) {
  const local = useMemo(() => {
    const tracks = new Map<string, CloudTrack>()
    for (const { youtubeId, title } of libraryTracks) {
      if (youtubeId && VIDEO_ID.test(youtubeId) && !tracks.has(youtubeId)) {
        tracks.set(youtubeId, { video_id: youtubeId, title: getTitle(title) })
      }
    }
    return tracks
  }, [libraryTracks])
  const [state, setState] = useState<CloudState | null>(null)
  const [syncVersion, setSyncVersion] = useState(0)
  const [hidden, setHidden] = useState<{ userId: string; ids: string[] } | null>(null)
  const current = userId && state?.userId === userId ? state : null
  const hiddenIds = hidden?.userId === userId ? hidden?.ids ?? [] : []

  useEffect(() => {
    const client = supabase
    if (!client || !userId) return

    const controller = new AbortController()
    const { signal } = controller
    let syncing = false
    let needsBackup = true

    const sync = async () => {
      if (signal.aborted || syncing) return
      syncing = true
      setState((previous) => ({
        userId, status: 'syncing', tracks: previous?.userId === userId ? previous.tracks : [],
      }))
      try {
        const changes = Object.entries(readChanges(userId))
        setHidden({ userId, ids: changes.flatMap(([id, title]) => title === null ? [id] : []) })

        for (let index = 0; index < changes.length; index += BATCH_SIZE) {
          const batch = changes.slice(index, index + BATCH_SIZE)
          const removals = batch.flatMap(([id, title]) => title === null ? [id] : [])
          const additions = batch.flatMap(([video_id, title]) => title === null ? [] : [{ video_id, title }])

          if (removals.length && !signal.aborted) {
            const { error } = await client.rpc('remove_library_tracks', {
              p_user_id: userId, p_video_ids: removals,
            }).abortSignal(signal)
            if (error) throw error
          }
          if (additions.length && !signal.aborted) {
            const { error } = await client.rpc('save_library_tracks', {
              p_user_id: userId, p_tracks: additions, p_readd: true,
            }).abortSignal(signal)
            if (error) throw error
          }
          if (signal.aborted) return

          const remaining = readChanges(userId)
          for (const [id, title] of batch) {
            if (remaining[id] === title) delete remaining[id]
          }
          writeChanges(userId, remaining)
        }

        if (needsBackup) {
          const tracks = [...local.values()]
          for (let index = 0; index < tracks.length; index += BATCH_SIZE) {
            if (signal.aborted) return
            const { error } = await client.rpc('save_library_tracks', {
              p_user_id: userId, p_tracks: tracks.slice(index, index + BATCH_SIZE),
            }).abortSignal(signal)
            if (error) throw error
          }
          needsBackup = false
        }

        const tracks = await listCloudTracks(userId, signal)
        if (!signal.aborted) {
          setHidden(null)
          setState({ userId, tracks, status: 'ready' })
        }
      } catch (error) {
        if (!signal.aborted) {
          const code = (error as { code?: string } | null)?.code
          setState((previous) => ({
            userId,
            status: 'error',
            tracks: previous?.userId === userId ? previous.tracks : [],
            error: code === 'PGRST202' || code === 'PGRST205' || code === '42P01'
              ? 'Supabase’te bulut kitaplığı SQL şemasını çalıştır.'
              : 'Bulut kitaplığı eşitlenemedi. Bekleyen değişiklikler yeniden denenecek.',
          }))
        }
      } finally {
        syncing = false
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
  }, [local, syncVersion, userId])

  const queueChange = (videoId: string, title: string | null) => {
    if (!userId || !VIDEO_ID.test(videoId)) return
    const changes = { ...readChanges(userId), [videoId]: title === null ? null : getTitle(title) }
    writeChanges(userId, changes)
    setHidden({ userId, ids: Object.keys(changes).filter((id) => changes[id] === null) })
    setSyncVersion((value) => value + 1)
  }

  const tracks = current?.tracks.filter((track) => !hiddenIds.includes(track.video_id)) ?? []

  return {
    count: tracks.length,
    missing: tracks.filter((track) => !local.has(track.video_id)),
    status: current?.status,
    error: current?.error,
    refresh: () => setSyncVersion((value) => value + 1),
    remove: (videoId: string) => queueChange(videoId, null),
    readd: (videoId: string, title: string) => queueChange(videoId, title),
    loadRestorable: async () => {
      if (!userId) return []
      const latest = await listCloudTracks(userId, AbortSignal.timeout(30_000))
      const changes = readChanges(userId)
      return latest.filter(({ video_id }) => changes[video_id] !== null)
    },
  }
}
