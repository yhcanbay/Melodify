import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { ListeningAccount, ListeningEvent, ListeningHistorySnapshot } from '../src/shared/melodify'
import { getYouTubeId } from './trackMetadata'

const UPLOAD_BATCH_SIZE = 100
const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
const VIDEO_URL = /^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}$/

type StoredEvent = ListeningEvent & {
  accountKey?: string
  synced?: true
}

function getAccountKey(account: ListeningAccount) {
  if (typeof account?.projectUrl !== 'string' || typeof account.userId !== 'string' || !UUID.test(account.userId)) {
    throw new Error('Geçersiz dinleme geçmişi hesabı.')
  }

  const url = new URL(account.projectUrl)
  if (url.protocol !== 'https:' || url.origin !== account.projectUrl) {
    throw new Error('Geçersiz Supabase proje adresi.')
  }

  return `${url.origin}#${account.userId.toLowerCase()}`
}

function toListeningEvent({ id, videoUrl, playedAt }: StoredEvent): ListeningEvent {
  return { id, videoUrl, playedAt }
}

function snapshot(events: StoredEvent[]): ListeningHistorySnapshot {
  return { total: events.length, recent: events.slice(-50).reverse().map(toListeningEvent) }
}

export class ListeningHistory {
  private events?: StoredEvent[]
  private queue = Promise.resolve()

  constructor(private readonly filePath: string) {}

  load() {
    return this.run(snapshot)
  }

  record(videoUrl: string, account?: ListeningAccount) {
    const youtubeId = getYouTubeId(videoUrl)
    if (!youtubeId) return this.load()

    const entry: StoredEvent = {
      id: randomUUID(),
      videoUrl: `https://www.youtube.com/watch?v=${youtubeId}`,
      playedAt: new Date().toISOString(),
      accountKey: account ? getAccountKey(account) : undefined,
    }
    return this.run(async (events) => {
      const next = [...events, entry]
      await this.save(next)
      return snapshot(next)
    })
  }

  pending(account: ListeningAccount) {
    const accountKey = getAccountKey(account)
    return this.run(async (events) => {
      // The signed-in account takes ownership of this profile's unassigned history on its first sync.
      const assigned = events.some((entry) => !entry.accountKey)
        ? events.map((entry) => entry.accountKey ? entry : { ...entry, accountKey })
        : events

      if (assigned !== events) await this.save(assigned)
      return assigned.filter((entry) => entry.accountKey === accountKey && !entry.synced)
        .slice(0, UPLOAD_BATCH_SIZE)
        .map(toListeningEvent)
    })
  }

  markSynced(account: ListeningAccount, ids: string[]) {
    if (!Array.isArray(ids) || ids.length > UPLOAD_BATCH_SIZE || ids.some((id) => typeof id !== 'string' || !UUID.test(id))) {
      throw new Error('Geçersiz dinleme kaydı kimliği.')
    }

    const accountKey = getAccountKey(account)
    const syncedIds = new Set(ids)
    return this.run(async (events) => {
      const next = events.map((entry): StoredEvent =>
        entry.accountKey === accountKey && syncedIds.has(entry.id) && !entry.synced
          ? { ...entry, synced: true }
          : entry,
      )
      if (next.some((entry, index) => entry !== events[index])) await this.save(next)
    })
  }

  private run<T>(operation: (events: StoredEvent[]) => T | Promise<T>): Promise<T> {
    const result = this.queue.then(async () => {
      this.events ??= await this.read()
      return operation(this.events)
    })
    this.queue = result.then(() => undefined, () => undefined)
    return result
  }

  private async read(): Promise<StoredEvent[]> {
    try {
      const data = JSON.parse(await fs.readFile(this.filePath, 'utf8')) as { version: number; events: StoredEvent[] }
      if (data?.version !== 1 || !Array.isArray(data.events) || data.events.some((entry) =>
        !entry ||
        typeof entry.id !== 'string' || !UUID.test(entry.id) ||
        typeof entry.videoUrl !== 'string' || !VIDEO_URL.test(entry.videoUrl) ||
        typeof entry.playedAt !== 'string' || !Number.isFinite(Date.parse(entry.playedAt)) ||
        (entry.accountKey !== undefined && typeof entry.accountKey !== 'string') ||
        (entry.synced !== undefined && (entry.synced !== true || !entry.accountKey)),
      )) {
        throw new Error('Dinleme geçmişi biçimi tanınamadı.')
      }
      return data.events
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
  }

  private async save(events: StoredEvent[]) {
    const temporaryPath = `${this.filePath}.tmp`
    await fs.mkdir(path.dirname(this.filePath), { recursive: true })
    await fs.writeFile(temporaryPath, JSON.stringify({ version: 1, events }), { encoding: 'utf8', mode: 0o600 })
    await fs.rename(temporaryPath, this.filePath)
    this.events = events
  }
}
