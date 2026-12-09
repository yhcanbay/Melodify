const paths = {
  library: 'M4 4h4v16H4zM11 4h4v16h-4zM18 4l3 15',
  search: 'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  playlists: 'M4 5h16M4 10h12M4 15h8M18 13v8m-4-4h8',
  queue: 'M4 5h16M4 10h16M4 15h9M4 20h9M17 14l5 3-5 3z',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z',
  music: 'M9 18V5l11-2v13M9 8l11-2M9 18a3 3 0 1 1-3-3c2 0 3 1 3 3M20 16a3 3 0 1 1-3-3c2 0 3 1 3 3',
  back: 'M15 5l-7 7 7 7',
  down: 'm6 9 6 6 6-6',
  play: 'M8 4l12 8-12 8z',
  pause: 'M7 4h3v16H7zM14 4h3v16h-3z',
  previous: 'M5 5v14m14-14L8 12l11 7z',
  next: 'M19 5v14M5 5l11 7-11 7z',
  drag: 'M5 7h14M5 12h14M5 17h14',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  heart: 'M20.8 4.8a5.5 5.5 0 0 0-7.8 0L12 5.9l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.4a5.5 5.5 0 0 0 0-7.8z',
  shuffle: 'M3 6h3c5 0 6 12 11 12h4m-3-3 3 3-3 3M3 18h3c1.5 0 2.7-1.2 3.7-2.8M14.3 8.8C15.3 7.2 16.5 6 18 6h3m-3-3 3 3-3 3',
  repeat: 'M3 11V8a3 3 0 0 1 3-3h14m-3-3 3 3-3 3m4 5v3a3 3 0 0 1-3 3H4m3 3-3-3 3-3',
  volume: 'M3 9v6h4l5 4V5L7 9zm13 0a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12',
  muted: 'M3 9v6h4l5 4V5L7 9zm13 1 5 5m0-5-5 5',
} as const

export type MobileIconName = keyof typeof paths

export function MobileIcon({ name }: { name: MobileIconName }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  )
}
