import { createClient } from '@supabase/supabase-js'

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string
export const supabase = createClient(SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY as string, {
  auth: { persistSession: true, autoRefreshToken: true },
})

/** Absolute link to a page of this site, e.g. siteUrl('/i/abc'), respecting the deploy base path. */
export function siteUrl(path: string) {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '')
  return `${window.location.origin}${base}${path}`
}

export function errText(e: unknown): string {
  if (!e) return 'Something went wrong.'
  if (typeof e === 'string') return e
  const m = (e as { message?: string }).message
  return m || 'Something went wrong.'
}

export const EVENT_LABEL: Record<string, string> = { ceremony: 'Ceremony', dinner: 'Dinner', party: 'Party' }
export const GROUP_LABEL: Record<string, string> = {
  A: 'A · Ceremony, dinner & party',
  B: 'B · Ceremony & party',
  C: 'C · Party only',
}
