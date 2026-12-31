import { createClient } from '@supabase/supabase-js'
import type { Database } from '../types/database'

export type SupabaseNetworkFailure = {
  method: string
  url: string
  error: string
}

let lastNetworkFailure: SupabaseNetworkFailure | null = null

function safeRequestUrl(input: RequestInfo | URL) {
  const requestUrl =
    input instanceof Request ? input.url : input instanceof URL ? input.href : input.toString()

  try {
    const url = new URL(requestUrl)
    for (const key of url.searchParams.keys()) {
      if (/^(apikey|access_token|refresh_token|token|code|secret)$/i.test(key)) {
        url.searchParams.set(key, '[redacted]')
      }
    }
    return url.toString()
  } catch {
    return requestUrl
  }
}

export function clearNetworkFailure() {
  lastNetworkFailure = null
}

export function takeNetworkFailure() {
  const failure = lastNetworkFailure
  lastNetworkFailure = null
  return failure
}

export function createSupabaseClient(url: string, anonKey: string) {
  const fetchWithDiagnostics: typeof fetch = async (input, init) => {
    const request = input instanceof Request ? input : null
    try {
      return await fetch(input, init)
    } catch (cause) {
      lastNetworkFailure = {
        method: (init?.method ?? request?.method ?? 'GET').toUpperCase(),
        url: safeRequestUrl(input),
        error: cause instanceof Error ? cause.message : String(cause),
      }
      throw cause
    }
  }

  return createClient<Database>(url, anonKey, {
    global: { fetch: fetchWithDiagnostics },
  })
}
