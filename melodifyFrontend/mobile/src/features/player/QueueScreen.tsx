import type { MobilePlaybackSnapshot } from '../../../../src/shared/mobile'
import { FeaturePlaceholder } from '../../components/FeaturePlaceholder'
import { usePlaybackCommand } from './usePlaybackCommand'
import { QueueList } from './QueueList'

export function QueueScreen({ snapshot }: { snapshot: MobilePlaybackSnapshot }) {
  const { dispatch, pending, error } = usePlaybackCommand()
  return (
    <div className="mobile-queue-screen">
      {snapshot.queue.length === 0 ? <FeaturePlaceholder icon="queue" title="Sıra boş" description="Bir parça seçtiğinde çalma sıran burada görünecek." availability={snapshot.availability} /> : (
        <QueueList tracks={snapshot.queue} currentTrackId={snapshot.currentTrackId} showTrackCount
          pending={pending || snapshot.restoring} onSelect={(trackId) => { void dispatch({ type: 'selectTrack', trackId }) }}
          onReorder={(trackIds) => { void dispatch({ type: 'reorder', trackIds }) }} />
      )}
      {error && <p className="mobile-error" role="alert">{error}</p>}
    </div>
  )
}
