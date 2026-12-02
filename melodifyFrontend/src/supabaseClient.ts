import { createClient } from '@supabase/supabase-js'

const configuredUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? ''
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? ''

function getProjectUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.href === `${url.origin}/` ? url.origin : ''
  } catch {
    return ''
  }
}

export const projectUrl = getProjectUrl(configuredUrl)
export const supabase = projectUrl && /^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)
  ? createClient(projectUrl, publishableKey, {
      auth: { detectSessionInUrl: false },
      global: {
        fetch: (input, init) => {
          const timeout = AbortSignal.timeout(15_000)
          const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout
          return fetch(input, { ...init, signal })
        },
      },
    })
  : null

export const cloudConfigError = !supabase && Boolean(configuredUrl || publishableKey)
