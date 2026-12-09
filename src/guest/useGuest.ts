import { useCallback, useEffect, useState } from 'react'
import { errText, supabase } from '../lib/supabase'

export type GuestPerson = { id: string; name: string | null; is_plus_one: boolean; dietary: string | null; responses: Record<string, Reply> }
/** An RSVP answer: yes, no, or maybe (a maybe must become yes or no by the RSVP deadline). */
export type Reply = boolean | 'maybe'
export type GuestEvent = { key: string; name: string; time_label: string | null; starts_at: string | null; venue_name: string | null; address: string | null; maps_query: string | null; description: string | null }
export type Portal = {
  household: { display_name: string; group: 'A' | 'B' | 'C'; invited_events: string[]; rsvp_submitted_at: string | null; rsvp_message: string | null; email?: string | null }
  unlocked: boolean
  deadline_passed?: boolean
  settings: Record<string, any>
  private?: { etransfer_email?: string | null }
  guests: GuestPerson[]
  events: GuestEvent[]
  timeline: { time_label: string | null; title: string; description: string | null; location: string | null }[]
  content: { id: string; section: string; title: string; body: string | null }[]
  requests: { kind: string; body: string; from_name: string | null; created_at: string }[]
}

export function useGuest(token: string | undefined) {
  const [data, setData] = useState<Portal | null>(null)
  const [state, setState] = useState<'loading' | 'ok' | 'missing' | 'error'>('loading')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!token) { setState('missing'); return }
    const { data, error } = await supabase.rpc('guest_portal', { p_token: token })
    if (error) { setError(errText(error)); setState('error'); return }
    if (!data) { setState('missing'); return }
    setData(data as Portal); setState('ok')
  }, [token])

  useEffect(() => { load() }, [load])
  return { data, setData, state, error, reload: load }
}

/** First names for the greeting: "rachel & charlie". */
export function greetingNames(p: Portal) {
  const names = p.guests.map(g => g.name || 'guest')
  return names.length ? names.join(' & ') : p.household.display_name
}

export function prettyDate(iso: string | undefined) {
  if (!iso) return ''
  const d = new Date(iso + 'T12:00:00')
  return d.toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
}
