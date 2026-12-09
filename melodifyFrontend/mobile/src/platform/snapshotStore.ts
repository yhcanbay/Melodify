import type { MobilePlaybackSnapshot, MobileSnapshot } from '../../../src/shared/mobile.ts'

export type SnapshotState = {
  phase: 'loading' | 'ready' | 'error'
  snapshot: MobileSnapshot | null
  error: string | null
}

export function createSnapshotStore(
  read: () => Promise<MobileSnapshot>,
  describeError: (error: unknown) => string,
  readPlayback?: () => Promise<MobilePlaybackSnapshot>,
) {
  let state: SnapshotState = { phase: 'loading', snapshot: null, error: null }
  let generation = 0
  let playbackGeneration = 0
  let readingAll = false
  let playbackDirty = false
  let disposed = false
  const listeners = new Set<() => void>()
  function publish(next: SnapshotState) {
    if (disposed) return
    state = next
    for (const listener of listeners) listener()
  }
  async function refreshPlayback() {
    if (disposed || !readPlayback) return
    if (readingAll) {
      playbackDirty = true
      return
    }
    if (!state.snapshot) return
    const request = ++playbackGeneration
    try {
      const playback = await readPlayback()
      if (request === playbackGeneration && state.snapshot) {
        publish({ ...state, snapshot: { ...state.snapshot, playback } })
      }
    } catch (error) {
      if (request === playbackGeneration) publish({ ...state, phase: 'error', error: describeError(error) })
    }
  }
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    async refresh() {
      if (disposed) return
      const request = ++generation
      playbackGeneration++
      readingAll = true
      publish({ ...state, phase: 'loading', error: null })
      try {
        const snapshot = await read()
        if (request === generation) publish({ phase: 'ready', snapshot, error: null })
      } catch (error) {
        if (request === generation) publish({ ...state, phase: 'error', error: describeError(error) })
      } finally {
        if (request === generation) {
          readingAll = false
          if (playbackDirty) {
            playbackDirty = false
            void refreshPlayback()
          }
        }
      }
    },
    refreshPlayback,
    dispose() {
      disposed = true
      generation++
      listeners.clear()
    },
  }
}
