import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initialNavigation, reduceNavigation } from '../mobile/src/app/navigation.ts'
import { createPreviewSnapshot } from '../mobile/src/platform/initialSnapshot.ts'
import { createSnapshotStore } from '../mobile/src/platform/snapshotStore.ts'
import { manageSubscriptions } from '../mobile/src/platform/subscriptions.ts'
import { assertMobileSnapshot } from '../mobile/src/platform/validateSnapshot.ts'
import { playlistBackup, playlistRowId, playlistRows, playablePlaylist } from '../mobile/src/features/playlists/playlistTracks.ts'
import { parseCloudPlaylist, reconcileCloudPlaylists } from '../src/shared/cloudPlaylists.ts'

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

test('Bulut listeleri boş cihaza gelir ve iki yönlü eşitleme yalnız daha yeni sürümleri aktarır', () => {
  const playlist = (id, date) => parseCloudPlaylist({
    id, name: id, description: '', createdAt: '2026-12-01', updatedAt: date,
    tracks: [{ title: 'Eksik parça', fileName: 'C:\\Müzik\\Şarkı.mp3', youtubeId: 'AAAAAAAAAAA' }],
  })
  const old = '2026-12-02T00:00:00Z'
  const recent = '2026-12-10T00:00:00Z'
  const remote = [playlist('bulut', recent), playlist('cihaz', old), playlist('eslesmis', recent), playlist('silinen', recent)]
  const local = [playlist('bulut', old), playlist('cihaz', recent), playlist('eslesmis', recent), playlist('yerel', recent)]
  const removed = new Set(['silinen'])
  assert.deepEqual(reconcileCloudPlaylists([], remote, removed).restore, remote.slice(0, 3))
  const { restore, upload } = reconcileCloudPlaylists(local, remote, removed)
  assert.deepEqual(restore, [remote[0]])
  assert.deepEqual(upload, [local[1], local[3]])
  assert.equal(restore[0].tracks[0].fileName, 'Şarkı.mp3')
  assert.equal(restore[0].updatedAt, '2026-12-10T00:00:00.000Z')
  assert.deepEqual(reconcileCloudPlaylists(remote, remote, removed), { restore: [], upload: [] })
})

test('Buluttan gelen eksik liste girdileri sırada kalır ve yedekte cihaz yolu yer almaz', () => {
  const snapshot = createPreviewSnapshot()
  const first = { id: 't1', libraryId: 'library', contentUri: 'content://private/music', title: 'Parça', fileName: 'Parça.mp3',
    relativePath: 'Müzik/Parça.mp3', artist: null, durationMs: null, youtubeId: 'BBBBBBBBBBB', access: 'available', modifiedTimeMs: 0, sizeBytes: 100 }
  const playlist = { id: 'pl', libraryId: 'library', name: 'Liste', description: '',
    createdAt: '2026-12-02T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z', trackIds: ['missing', 'local'],
    entries: [
      { id: 'missing', trackId: null, title: 'Başka parça', fileName: 'Başka parça.mp3', extension: 'mp3', addedAt: null, youtubeId: 'AAAAAAAAAAA' },
      { id: 'local', trackId: 't1', title: 'Parça', fileName: 'C:\\Music\\Parça.mp3', extension: 'mp3', addedAt: null, youtubeId: 'BBBBBBBBBBB' },
    ] }
  snapshot.playlists.playlists = [playlist]
  assertMobileSnapshot(snapshot)
  const rows = playlistRows(playlist, new Map([['t1', first]]))
  assert.deepEqual(rows.map(playlistRowId), ['missing', 'local'])
  assert.deepEqual(playablePlaylist(rows).map(({ id }) => id), ['t1'])
  const backup = playlistBackup(playlist)
  assert.deepEqual(backup.tracks.map(({ fileName }) => fileName), ['Başka parça.mp3', 'Parça.mp3'])
  assert.ok(!JSON.stringify(backup).includes('content://'))
  assert.ok(backup.tracks.every((track) => !('filePath' in track)))
})

test('Ayarlar ve oynatıcıdan geri dönüş, seçili ana sekmeyi korur', () => {
  const downloads = reduceNavigation(initialNavigation, { type: 'selectTab', tab: 'downloads' })
  for (const type of ['openSettings', 'openPlayer']) {
    assert.deepEqual(reduceNavigation(reduceNavigation(downloads, { type }), { type: 'back' }), downloads)
  }
  assert.deepEqual(reduceNavigation(downloads, { type: 'back' }), initialNavigation)
})

test('Ana sekme seçimi açık katmanı kapatır', () => {
  const settings = reduceNavigation(initialNavigation, { type: 'openSettings' })
  assert.deepEqual(reduceNavigation(settings, { type: 'selectTab', tab: 'playlists' }), { tab: 'playlists', overlay: null, playlistId: null })
})

test('Liste ayrıntısından Ayarlar ve oynatıcıya geçiş geri dönüş sırasını korur', () => {
  const detail = reduceNavigation(initialNavigation, { type: 'openPlaylist', playlistId: 'playlist-1' })
  for (const type of ['openSettings', 'openPlayer']) {
    assert.deepEqual(reduceNavigation(reduceNavigation(detail, { type }), { type: 'back' }), detail)
  }
  const list = reduceNavigation(detail, { type: 'back' })
  assert.deepEqual(list, { tab: 'playlists', overlay: null, playlistId: null })
  assert.deepEqual(reduceNavigation(list, { type: 'back' }), initialNavigation)
})

test('Tarayıcı durumu cihaz işlemlerini kullanılabilir göstermez ve değiştirilebilir ortak nesne paylaşmaz', () => {
  const first = createPreviewSnapshot()
  assertMobileSnapshot(first)
  assert.equal(first.settings.platform, 'web')
  for (const feature of Object.values(first)) assert.equal(feature.availability.state, 'unavailable')
  first.settings.tools[0].ready = true
  assert.equal(createPreviewSnapshot().settings.tools[0].ready, false)
})

test('Uyumsuz native protokol ve bozuk medya verisi reddedilir', () => {
  const invalidProtocol = createPreviewSnapshot()
  invalidProtocol.settings.protocolVersion = 99
  assert.throws(() => assertMobileSnapshot(invalidProtocol), { code: 'BRIDGE_VERSION_MISMATCH' })
  const invalidTrack = createPreviewSnapshot()
  invalidTrack.library.tracks = [{ id: 'track', contentUri: 'C:\\Music\\song.mp3' }]
  assert.throws(() => assertMobileSnapshot(invalidTrack), { code: 'INVALID_SNAPSHOT' })
  const invalidProgress = createPreviewSnapshot()
  invalidProgress.downloads.jobs = [{ id: 'job', sourceUrl: 'url', targetFolderId: 'folder', title: 'track', stage: 'downloading', progress: 150, error: null, outputUri: null }]
  assert.throws(() => assertMobileSnapshot(invalidProgress), { code: 'INVALID_SNAPSHOT' })
  const invalidTool = createPreviewSnapshot()
  invalidTool.settings.tools[0].ready = true
  assert.throws(() => assertMobileSnapshot(invalidTool), { code: 'INVALID_SNAPSHOT' })
})

test('Erişilemeyen kitaplık ve eksik parça son kimlikleriyle görüntülenebilir', () => {
  const snapshot = createPreviewSnapshot()
  snapshot.library.folder = { id: 'library', treeUri: 'content://test/tree/music', name: 'Müzik', access: 'unmounted' }
  snapshot.library.tracks = [{ id: 'stable-track', libraryId: 'library', contentUri: 'content://test/track/1', fileName: 'Parça.mp3', relativePath: 'Albüm/Parça.mp3', title: 'Parça', artist: null, durationMs: null, youtubeId: null, access: 'missing', modifiedTimeMs: 0, sizeBytes: 0 }]
  assertMobileSnapshot(snapshot)
  snapshot.library.folder.access = 'revoked'
  assertMobileSnapshot(snapshot)
  snapshot.library.tracks[0].access = 'granted'
  assert.throws(() => assertMobileSnapshot(snapshot), { code: 'INVALID_SNAPSHOT' })
})

test('Tamamlandı durumu doğrulanmış MP3, kapak ve gerçek çıktı URI gerektirir', () => {
  const snapshot = createPreviewSnapshot()
  const job = {
    id: 'job', sourceUrl: 'https://www.youtube.com/watch?v=BaW_jenozKc', targetFolderId: 'folder',
    title: 'Deneme', stage: 'completed', progress: 100, error: null, outputUri: 'content://test/audio/1',
    validation: { title: 'Deneme', artist: '', durationMs: 10000, hasEmbeddedJpeg: true, audioCodec: 'mp3', sha256: 'a'.repeat(64) },
  }
  snapshot.downloads.jobs = [job]
  assertMobileSnapshot(snapshot)
  job.outputUri = 'C:\\Music\\song.mp3'
  assert.throws(() => assertMobileSnapshot(snapshot), { code: 'INVALID_SNAPSHOT' })
  job.outputUri = 'content://test/audio/1'
  job.validation.hasEmbeddedJpeg = false
  assert.throws(() => assertMobileSnapshot(snapshot), { code: 'INVALID_SNAPSHOT' })
})

test('Oynatıcı kurtarması duraklatılmış konum ve tekrar sayacını doğrular', () => {
  const snapshot = createPreviewSnapshot()
  snapshot.playback.positionMs = 2400
  snapshot.playback.durationMs = 9936
  snapshot.playback.repeat = 'once'
  snapshot.playback.repeatPass = 1
  snapshot.playback.volume = 0.2
  assertMobileSnapshot(snapshot)
  snapshot.playback.volume = 1.5
  assert.throws(() => assertMobileSnapshot(snapshot), { code: 'INVALID_SNAPSHOT' })
  snapshot.playback.volume = 1
  snapshot.playback.repeatPass = 2
  assert.throws(() => assertMobileSnapshot(snapshot), { code: 'INVALID_SNAPSHOT' })
})

test('Öne dönüşte alınan yeni native durumu eski istek sonucuyla değişmez', async () => {
  const older = deferred()
  const newer = deferred()
  let reads = 0
  const store = createSnapshotStore(() => (++reads === 1 ? older.promise : newer.promise), String)
  const firstRefresh = store.refresh()
  const secondRefresh = store.refresh()
  const latest = createPreviewSnapshot()
  latest.playback.positionMs = 42000
  newer.resolve(latest)
  await secondRefresh
  older.resolve(createPreviewSnapshot())
  await firstRefresh
  assert.equal(store.getSnapshot().snapshot.playback.positionMs, 42000)
  store.dispose()
})

test('Oynatıcı olayı kitaplığı okumaz ve geç dönen eski oynatıcı durumunu reddeder', async () => {
  const older = deferred()
  const newer = deferred()
  const initial = createPreviewSnapshot()
  let fullReads = 0
  let playbackReads = 0
  const store = createSnapshotStore(async () => { fullReads++; return initial }, String,
    () => (++playbackReads === 1 ? older.promise : newer.promise))

  await store.refresh()
  const first = store.refreshPlayback()
  const second = store.refreshPlayback()
  newer.resolve({ ...initial.playback, positionMs: 2500 })
  await second
  older.resolve({ ...initial.playback, positionMs: 500 })
  await first
  assert.equal(fullReads, 1)
  assert.equal(store.getSnapshot().snapshot.library, initial.library)
  assert.equal(store.getSnapshot().snapshot.playback.positionMs, 2500)
  store.dispose()
})

test('Öne dönüş sürerken alınan oynatıcı olayı tam durumla birlikte kaybolmaz', async () => {
  const full = deferred()
  const playback = deferred()
  const initial = createPreviewSnapshot()
  let playbackReads = 0
  const store = createSnapshotStore(() => full.promise, String, () => { playbackReads++; return playback.promise })
  const refresh = store.refresh()
  await store.refreshPlayback()
  assert.equal(playbackReads, 0)
  full.resolve(initial)
  await refresh
  assert.equal(playbackReads, 1)
  playback.resolve({ ...initial.playback, positionMs: 1000 })
  await playback.promise
  assert.equal(store.getSnapshot().snapshot.playback.positionMs, 1000)
  store.dispose()
})

test('Yenileme hatası son durumu korur ve tekrar denemeyle düzelir', async () => {
  let fail = false
  const store = createSnapshotStore(async () => {
    if (fail) throw new Error('Bağlantı kesildi')
    return createPreviewSnapshot()
  }, (error) => error.message)
  await store.refresh()
  fail = true
  await store.refresh()
  assert.equal(store.getSnapshot().phase, 'error')
  assert.equal(store.getSnapshot().error, 'Bağlantı kesildi')
  assert.ok(store.getSnapshot().snapshot)
  fail = false
  await store.refresh()
  assert.equal(store.getSnapshot().phase, 'ready')
  assert.equal(store.getSnapshot().error, null)
  store.dispose()
})

test('Kapatılmış ekranın bekleyen isteği durum veya abonelik güncellemez', async () => {
  const request = deferred()
  const store = createSnapshotStore(() => request.promise, String)
  let changes = 0
  store.subscribe(() => changes++)
  const refresh = store.refresh()
  store.dispose()
  request.resolve(createPreviewSnapshot())
  await refresh
  assert.equal(changes, 1)
  assert.equal(store.getSnapshot().snapshot, null)
})

test('Geç kurulan native abonelik kapanıştan sonra yalnız bir kez temizlenir', async () => {
  const registration = deferred()
  let removed = 0
  const unsubscribe = manageSubscriptions([registration.promise], (error) => { throw error })
  unsubscribe()
  unsubscribe()
  registration.resolve({ remove: async () => { removed++ } })
  await registration.promise
  await Promise.resolve()
  assert.equal(removed, 1)
})

test('Aktif native abonelik temizlenir ve kayıt hatası bildirilir', async () => {
  let removed = 0
  const errors = []
  const unsubscribe = manageSubscriptions([
    Promise.resolve({ remove: async () => { removed++ } }),
    Promise.reject(new Error('Olay bağlantısı kurulamadı')),
  ], (error) => errors.push(error.message))
  await new Promise((resolve) => setImmediate(resolve))
  unsubscribe()
  await Promise.resolve()
  assert.equal(removed, 1)
  assert.deepEqual(errors, ['Olay bağlantısı kurulamadı'])
})
