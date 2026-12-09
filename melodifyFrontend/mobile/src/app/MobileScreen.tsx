import type { Appearance } from '../../../src/shared/appearance'
import type { MobileSnapshot } from '../../../src/shared/mobile'
import { DownloadsScreen } from '../features/downloads/DownloadsScreen'
import { LibraryScreen } from '../features/library/LibraryScreen'
import { PlayerScreen } from '../features/player/PlayerScreen'
import { QueueScreen } from '../features/player/QueueScreen'
import { PlaylistsScreen } from '../features/playlists/PlaylistsScreen'
import { SettingsScreen } from '../features/settings/SettingsScreen'
import type { useMobileCloud } from '../features/cloud/useMobileCloud'
import type { useMobilePlaylists } from '../features/playlists/useMobilePlaylists'
import { isDownloadActive } from '../features/downloads/downloadLabels'
import type { MobileNavigation } from './navigation'

export function MobileScreen({ navigation, snapshot, cloud, cloudPlaylists, appearance, onAppearanceChange, onRefresh, onOpenPlaylist, onOpenSettings, onOpenQueue }: {
  navigation: MobileNavigation
  snapshot: MobileSnapshot
  cloud: ReturnType<typeof useMobileCloud>
  cloudPlaylists: ReturnType<typeof useMobilePlaylists>
  appearance: Appearance
  onAppearanceChange: (value: Appearance) => void
  onRefresh: () => void
  onOpenPlaylist: (playlistId: string) => void
  onOpenSettings: () => void
  onOpenQueue: () => void
}) {
  if (navigation.overlay === 'settings') {
    return <SettingsScreen snapshot={snapshot} cloud={cloud} appearance={appearance} onAppearanceChange={onAppearanceChange} onRefresh={onRefresh} />
  }
  if (navigation.overlay === 'player') return <PlayerScreen snapshot={snapshot.playback} playlists={snapshot.playlists} folder={snapshot.library.folder} onOpenQueue={onOpenQueue} />

  switch (navigation.tab) {
    case 'library': return <LibraryScreen snapshot={snapshot.library} currentTrackId={snapshot.playback.currentTrackId} playlists={snapshot.playlists.playlists} onCloudRemove={cloud.history.user ? cloud.remove : undefined} />
    case 'downloads': return <DownloadsScreen snapshot={snapshot.downloads} folder={snapshot.settings.downloadFolder} />
    case 'playlists': return (
      <PlaylistsScreen snapshot={snapshot.playlists} library={snapshot.library} selectedId={navigation.playlistId} onOpen={onOpenPlaylist}
        cloud={cloudPlaylists} cloudConfigured={cloud.history.cloudConfigured} onOpenSettings={onOpenSettings}
        downloadBusy={snapshot.downloads.jobs.some(isDownloadActive) || snapshot.downloads.search.state === 'searching'}
        engineReady={snapshot.downloads.engineReady} />
    )
    case 'queue': return <QueueScreen snapshot={snapshot.playback} />
  }
}
