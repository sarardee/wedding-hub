import { useEffect, useRef, useState } from 'react'
import { errText, supabase } from '../lib/supabase'
import { Household, loadHouseholds } from './Guests'
import { useHost } from './HostApp'

/** A guest as the planner draws them. status 'Maybe' can be hidden with its "Show Maybes" switch. */
type PlanGuest = { id: string; name: string; status: 'Yes' | 'Maybe'; side: string; rel: string; al: string }
type Bridge = { state: unknown; guests: PlanGuest[]; write: boolean; save: (state: unknown) => Promise<void> }
declare global { interface Window { PLANNER?: Bridge } }

const COUPLE: PlanGuest[] = [
  { id: 'n:Sara', name: 'Sara', status: 'Yes', side: 'Sara', rel: 'Bride', al: '' },
  { id: 'n:Michael', name: 'Michael', status: 'Yes', side: 'Michael', rel: 'Groom', al: '' },
]

/** Everyone invited to dinner who hasn't said no, main guest first, then their plus-ones. */
function dinnerGuests(hs: Household[]): PlanGuest[] {
  const out: PlanGuest[] = [...COUPLE]
  for (const h of hs) {
    if (!h.invited_events.includes('dinner') || /^TEST\b/.test(h.display_name)) continue
    const maybeInvite = /invite:\s*maybe/i.test(h.notes ?? '')
    const main = h.guests.find(g => !g.is_plus_one)?.name ?? h.display_name
    for (const g of h.guests) {
      const r = g.rsvp_responses.find(x => x.event_key === 'dinner')
      if (r?.attending === false) continue
      out.push({
        id: g.id,
        name: g.name ?? `Guest of ${main}`,
        status: maybeInvite || (r && r.attending === null) ? 'Maybe' : 'Yes',
        side: h.side || 'Both',
        rel: g.is_plus_one ? `+1 of ${main}` : g.relationship ?? '',
        al: g.dietary ?? '',
      })
    }
  }
  return out
}

/** Floor plan of the Angus House with every layout, seat assignments and a 3D walk-through.
 *  The planner itself is public/seating-planner.html; it talks to this page through window.PLANNER. */
export default function Seating() {
  const { can } = useHost()
  const write = can('seating', true)
  const [ready, setReady] = useState(false)
  const [err, setErr] = useState('')
  const frame = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    let live = true
    ;(async () => {
      try {
        const [plan, hs] = await Promise.all([
          supabase.from('seating_planner').select('state, updated_at').eq('id', 1).maybeSingle(),
          loadHouseholds(),
        ])
        if (plan.error) throw plan.error
        let stamp: string | null = plan.data?.updated_at ?? null
        window.PLANNER = {
          state: plan.data?.state ?? null,
          guests: dinnerGuests(hs),
          write,
          async save(state) {
            const q = stamp
              ? supabase.from('seating_planner').update({ state }).eq('id', 1).eq('updated_at', stamp)
              : supabase.from('seating_planner').insert({ id: 1, state })
            const { data, error } = await q.select('updated_at')
            if (error) throw error
            if (!data?.length) throw new Error('conflict')
            stamp = data[0].updated_at
          },
        }
        if (live) setReady(true)
      } catch (e) { if (live) setErr(errText(e)) }
    })()
    return () => {
      live = false
      try { (frame.current?.contentWindow as (Window & { flushSave?: () => void }) | null)?.flushSave?.() } catch { /* gone */ }
    }
  }, [write])

  return (
    <>
      <h1>Seating</h1>
      <p className="lede">Dinner at the Angus House. Pick a layout, drag tables into place, then tap a guest and a seat. "Open 3D" walks you through the room. Changes save on their own.
        The guest list comes from Guests &amp; invites: anyone who says no to dinner leaves the list and their seat frees up.</p>
      {err && <div className="msg bad">{err}</div>}
      {ready && <iframe ref={frame} className="planner-frame" title="Seating planner" src={`${import.meta.env.BASE_URL}seating-planner.html`} />}
      {!ready && !err && <p>Loading…</p>}
    </>
  )
}
