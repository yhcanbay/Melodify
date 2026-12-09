import { useCallback, useLayoutEffect, useRef, useState } from 'react'

export function useTrackViewport(count: number, baseRowHeight: number, initialIndex = -1) {
  const viewport = useRef<HTMLDivElement>(null)
  const fontProbe = useRef<HTMLSpanElement>(null)
  const initialRevealed = useRef(false)
  const [scrollTop, setScrollTop] = useState(0)
  const [height, setHeight] = useState(0)
  const [rowHeight, setRowHeight] = useState(baseRowHeight)
  const top = Math.min(scrollTop, Math.max(0, count * rowHeight - height))
  const start = Math.max(0, Math.floor(top / rowHeight) - 4)
  const end = Math.min(count, Math.ceil((top + height) / rowHeight) + 4)

  useLayoutEffect(() => {
    const element = viewport.current
    if (!element) return
    function measure() {
      if (!element) return
      setHeight(element.clientHeight)
      setRowHeight(Math.max(baseRowHeight, Math.ceil(parseFloat(getComputedStyle(element).fontSize) * baseRowHeight / 16)))
    }
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(element)
    if (fontProbe.current) resize.observe(fontProbe.current)
    return () => resize.disconnect()
  }, [baseRowHeight])

  const syncScroll = useCallback(() => {
    setScrollTop(viewport.current?.scrollTop ?? 0)
  }, [])

  const reveal = useCallback((index: number, center = false) => {
    const element = viewport.current
    if (!element) return
    const rowTop = index * rowHeight
    if (center) element.scrollTop = rowTop - (element.clientHeight - rowHeight) / 2
    else if (rowTop < element.scrollTop) element.scrollTop = rowTop
    else if (rowTop + rowHeight > element.scrollTop + element.clientHeight) element.scrollTop = rowTop + rowHeight - element.clientHeight
    syncScroll()
    return element
  }, [rowHeight, syncScroll])

  useLayoutEffect(() => {
    if (initialRevealed.current || !height || initialIndex < 0) return
    reveal(initialIndex, true)
    initialRevealed.current = true
  }, [height, initialIndex, reveal])

  return { viewport, fontProbe, start, end, rowHeight, syncScroll, reveal }
}
