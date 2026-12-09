import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { MobileDialog } from '../../components/MobileDialog'
import { MobileIcon } from '../../components/MobileIcon'
import { TrackRow } from '../../components/TrackRow'
import { useTrackViewport } from '../../components/useTrackViewport'
import { playlistRowId } from '../playlists/playlistTracks'
import type { PlaylistRow } from '../playlists/playlistTracks'

type Drop = { from: number; boundary: number }
type Drag = Drop & { pointerId: number; startY: number; y: number; moving: boolean; ids: string[] }

function destination({ from, boundary }: Drop) {
  return boundary > from ? boundary - 1 : boundary
}

export function QueueList({ tracks, currentTrackId, showTrackCount, pending, onSelect, onReorder }: {
  tracks: PlaylistRow[]
  currentTrackId?: string | null
  showTrackCount?: boolean
  pending: boolean
  onSelect: (id: string) => void
  onReorder: (ids: string[]) => void
}) {
  const [moveTrackId, setMoveTrackId] = useState<string | null>(null)
  const [drop, setDrop] = useState<Drop | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const frame = useRef(0)
  const currentIndex = currentTrackId ? tracks.findIndex((track) => track.id === currentTrackId) : -1
  const { viewport, fontProbe, start, end, rowHeight, syncScroll, reveal } = useTrackViewport(tracks.length, 58, currentIndex)
  const moveIndex = moveTrackId ? tracks.findIndex((track) => playlistRowId(track) === moveTrackId) : -1
  const canSort = tracks.length > 1

  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  function move(from: number, to: number) {
    if (pending || from === to) return
    const ids = tracks.map(playlistRowId)
    const [id] = ids.splice(from, 1)
    ids.splice(to, 0, id)
    onReorder(ids)
  }

  function focusTrack(index: number) {
    const element = reveal(index)
    requestAnimationFrame(() => element?.querySelector<HTMLButtonElement>(`[data-queue-index="${index}"] button:not(:disabled)`)?.focus({ preventScroll: true }))
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || !tracks.length || drop) return
    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-queue-index]')
    const index = row ? Number(row.dataset.queueIndex) : -1
    const to = event.key === 'Home' ? 0 : event.key === 'End' ? tracks.length - 1 : index + (event.key === 'ArrowDown' ? 1 : -1)
    event.preventDefault()
    focusTrack(Math.max(0, Math.min(tracks.length - 1, to)))
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>, from: number) {
    if (pending || !event.isPrimary || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { from, boundary: from, pointerId: event.pointerId, startY: event.clientY, y: event.clientY, moving: false, ids: tracks.map(playlistRowId) }
  }

  function updateBoundary(element: HTMLDivElement, drag: Drag) {
    const boundary = Math.round((element.scrollTop + drag.y - element.getBoundingClientRect().top) / rowHeight)
    const bounded = Math.max(0, Math.min(drag.ids.length, boundary))
    if (bounded !== drag.boundary) {
      drag.boundary = bounded
      setDrop({ from: drag.from, boundary: bounded })
    }
  }

  function scrollWhileDragging() {
    const element = viewport.current
    const drag = dragRef.current
    if (!element || !drag?.moving) return
    const { top, bottom } = element.getBoundingClientRect()
    const edge = Math.min(48, element.clientHeight / 3)
    const previousScroll = element.scrollTop
    if (drag.y < top + edge) element.scrollTop -= Math.min(22, (top + edge - drag.y) / 3)
    else if (drag.y > bottom - edge) element.scrollTop += Math.min(22, (drag.y - bottom + edge) / 3)
    if (element.scrollTop !== previousScroll) updateBoundary(element, drag)
    frame.current = requestAnimationFrame(scrollWhileDragging)
  }

  function continueDrag(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    drag.y = event.clientY
    if (!drag.moving) {
      if (Math.abs(drag.y - drag.startY) < 6) return
      drag.moving = true
      event.currentTarget.setPointerCapture(event.pointerId)
      setDrop({ from: drag.from, boundary: drag.boundary })
      frame.current = requestAnimationFrame(scrollWhileDragging)
    }
    updateBoundary(event.currentTarget, drag)
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>, canceled = false) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    if (!drag.moving) return
    cancelAnimationFrame(frame.current)
    setDrop(null)
    if (canceled || drag.ids.length !== tracks.length || drag.ids.some((id, index) => playlistRowId(tracks[index]) !== id)) return
    move(drag.from, destination(drag))
  }

  if (!tracks.length) return null

  return (
    <div className="mobile-queue-view">
      {showTrackCount && <p className="mobile-list-status">{tracks.length} parça</p>}
      <span className="mobile-sr-only" role="status">{drop && `${tracks[drop.from]?.title}, hedef sıra ${destination(drop) + 1}`}</span>
      <div ref={viewport} className="mobile-queue-viewport" tabIndex={0} role="region" aria-label="Sıradaki parçalar"
        onScroll={syncScroll} onKeyDown={navigate} onPointerMove={continueDrag} onPointerUp={(event) => finishDrag(event)}
        onPointerCancel={(event) => finishDrag(event, true)} onLostPointerCapture={(event) => { if (event.target === event.currentTarget) finishDrag(event, true) }}>
        <span ref={fontProbe} className="mobile-font-probe" aria-hidden="true">M</span>
        <ol className="mobile-track-list" aria-label="Çalma sırası">
          {start > 0 && <li role="presentation" aria-hidden="true" style={{ height: start * rowHeight }} />}
          {tracks.slice(start, end).map((track, offset) => {
            const index = start + offset
            return (
              <TrackRow key={playlistRowId(track)} track={track} current={track.id === currentTrackId} disabled={pending || !!drop}
                onPlay={() => onSelect(playlistRowId(track))} index={index} total={tracks.length} height={rowHeight} data-queue-index={index}
                data-drop-edge={drop?.boundary === index ? 'before' : index === tracks.length - 1 && drop?.boundary === tracks.length ? 'after' : undefined}
                data-dragging={drop?.from === index || undefined}
                action={(
                  <button type="button" className="mobile-icon-button mobile-drag-handle" disabled={pending || !canSort}
                    aria-label={`${track.title} taşı`} aria-haspopup="dialog"
                    onPointerDown={(event) => startDrag(event, index)} onClick={() => setMoveTrackId(playlistRowId(track))}>
                    <MobileIcon name="drag" />
                  </button>
                )} />
            )
          })}
          {end < tracks.length && <li role="presentation" aria-hidden="true" style={{ height: (tracks.length - end) * rowHeight }} />}
        </ol>
      </div>
      {moveIndex >= 0 && (
        <MobileDialog title={tracks[moveIndex].title} busy={pending} onCancel={() => setMoveTrackId(null)}>
          <div className="mobile-button-row">
            <button type="button" className="mobile-action-button" disabled={pending || moveIndex === 0} onClick={() => { move(moveIndex, moveIndex - 1); setMoveTrackId(null) }}>Yukarı taşı</button>
            <button type="button" className="mobile-action-button" disabled={pending || moveIndex === tracks.length - 1} onClick={() => { move(moveIndex, moveIndex + 1); setMoveTrackId(null) }}>Aşağı taşı</button>
          </div>
        </MobileDialog>
      )}
    </div>
  )
}
