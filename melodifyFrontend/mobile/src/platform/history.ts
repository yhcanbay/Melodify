import { registerPlugin } from '@capacitor/core'
import type { PluginListenerHandle } from '@capacitor/core'
import type { ListeningAccount, ListeningEvent, ListeningHistorySnapshot } from '../../../src/shared/melodify'
import type { ListeningStorage } from '../../../src/shared/useListeningHistory'
import { manageSubscriptions } from './subscriptions'

interface HistoryPlugin {
  getSnapshot(): Promise<ListeningHistorySnapshot & { writeError: boolean }>
  setAccount(options: { account: ListeningAccount | null }): Promise<void>
  getPending(account: ListeningAccount): Promise<{ events: ListeningEvent[] }>
  markSynced(options: ListeningAccount & { ids: string[] }): Promise<void>
  addListener(event: 'historyChanged', listener: () => void): Promise<PluginListenerHandle>
}

const native = registerPlugin<HistoryPlugin>('MelodifyHistory')

function events(value: ListeningEvent[]) {
  if (!Array.isArray(value) || value.some((entry) => !entry || typeof entry.id !== 'string' ||
      !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(entry.id) || typeof entry.videoUrl !== 'string' ||
      !/^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}$/.test(entry.videoUrl) ||
      typeof entry.playedAt !== 'string' || !Number.isFinite(Date.parse(entry.playedAt)))) {
    throw new Error('Dinleme kaydı geçersiz.')
  }
  return value
}

export const mobileHistoryStorage: ListeningStorage = {
  async loadListeningHistory() {
    const result = await native.getSnapshot()
    if (result.writeError || !Number.isSafeInteger(result.total) || result.total < 0) throw new Error('Dinleme geçmişi okunamadı.')
    return { total: result.total, recent: events(result.recent) }
  },
  setAccount: (account) => native.setAccount({ account }),
  getPendingListeningEvents: async (account) => events((await native.getPending(account)).events),
  markListeningEventsSynced: (account, ids) => native.markSynced({ ...account, ids }),
  subscribe: (listener) => manageSubscriptions([native.addListener('historyChanged', listener)], () => {}),
}
