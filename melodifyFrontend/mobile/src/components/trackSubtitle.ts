import type { MobileTrack } from '../../../src/shared/mobile'

export function trackSubtitle(track: MobileTrack): string {
  if (track.access === 'missing') return 'Dosya bulunamadı'
  const seen = new Set([track.title.trim().toLocaleLowerCase('tr')])
  const credits: string[] = []
  for (const value of [track.artist, track.album]) {
    const credit = value?.trim()
    if (!credit) continue
    const key = credit.toLocaleLowerCase('tr')
    if (seen.has(key)) continue
    seen.add(key)
    credits.push(credit)
  }
  return credits.join(' · ')
}
