import { useListeningHistory as useHistory } from './shared/useListeningHistory'

export function useListeningHistory() {
  return useHistory(window.melodifyApi)
}
