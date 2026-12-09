import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { EVENT_LABEL, supabase } from '../lib/supabase'
import { Pill, Row, fmtDate, money } from './Crud'
import { Household, eventCounts, loadHouseholds } from './Guests'
import { useHost } from './HostApp'
import PrivateDetails from './PrivateDetails'

export default function Overview() {
  const { me, can } = useHost()
  const [hs, setHs] = useState<Household[]>([])
  const [tasks, setTasks] = useState<Row[]>([])
  const [qs, setQs] = useState<Row[]>([])
  const [budget, setBudget] = useState<Row[]>([])
  const [reqs, setReqs] = useState<Row[]>([])
  const [vendors, setVendors] = useState<Row[]>([])

  useEffect(() => {
    if (can('guests')) loadHouseholds().then(setHs).catch(() => {})
    if (can('tasks')) supabase.from('tasks').select('*').neq('status', 'done').order('due_date', { nullsFirst: false }).limit(8).then(r => setTasks(r.data ?? []))
    if (can('questions')) supabase.from('questions').select('*').eq('status', 'open').order('created_at').then(r => setQs(r.data ?? []))
    if (can('budget')) supabase.from('budget_items').select('estimated,actual,paid').then(r => setBudget(r.data ?? []))
    if (can('requests')) supabase.from('guest_requests').select('*').order('created_at', { ascending: false }).limit(6).then(r => setReqs(r.data ?? []))
    if (can('vendors')) supabase.from('vendors').select('status').then(r => setVendors(r.data ?? []))
  }, [])

  const days = Math.ceil((new Date('2027-04-10T13:00:00-07:00').getTime() - Date.now()) / 864e5)
  const counts = eventCounts(hs)
  const replied = hs.filter(h => h.rsvp_submitted_at).sort((a, b) => b.rsvp_submitted_at!.localeCompare(a.rsvp_submitted_at!))
  const diets = hs.flatMap(h => h.guests.filter(g => g.dietary).map(g => ({ who: g.name ?? `${h.display_name} (+1)`, d: g.dietary })))
  const today = new Date().toISOString().slice(0, 10)
  const est = budget.reduce((a, r) => a + (Number(r.estimated) || 0), 0)
  const act = budget.reduce((a, r) => a + (Number(r.actual ?? r.estimated) || 0), 0)
  const paid = budget.reduce((a, r) => a + (Number(r.paid) || 0), 0)

  return (
    <>
      <h1>Hi {me.display_name || 'there'}!</h1>
      <p className="lede">{days > 0 ? `${days} days to go until April 10, 2027.` : 'It’s wedding time!'}</p>
      <div className="stats">
        {can('guests') && <>
          <div className="stat"><b>{hs.filter(h => h.invite_status !== 'not_sent').length}/{hs.length}</b><span>invites sent</span></div>
          <div className="stat"><b>{replied.length}/{hs.length}</b><span>invites replied</span></div>
          {counts.map(c => <div className="stat" key={c.ev}><b>{c.yes}</b><span>coming to {EVENT_LABEL[c.ev].toLowerCase()} ({c.maybe > 0 ? `${c.maybe} maybe, ` : ''}{c.pending} waiting)</span></div>)}
        </>}
        {can('tasks') && <div className="stat"><b>{tasks.filter(t => t.due_date && t.due_date < today).length}</b><span>overdue to-dos</span></div>}
        {can('questions') && <div className="stat"><b>{qs.length}</b><span>open questions</span></div>}
        {can('vendors') && <div className="stat"><b>{vendors.filter(v => ['booked', 'paid'].includes(v.status)).length}/{vendors.length}</b><span>vendors booked</span></div>}
        {can('budget') && <div className="stat"><b>{money(act || est)}</b><span>budget · {money(paid)} paid</span></div>}
      </div>
      <PrivateDetails />
      <div className="grid2">
        {can('tasks') && <div className="panel"><h2>Next up <Link className="small" to="/host/tasks">all to-dos →</Link></h2>
          {tasks.length === 0 ? <p className="muted">Nothing on the list.</p> :
            <table className="ht"><tbody>{tasks.map(t => <tr key={t.id}><td>{t.title}</td><td><Pill v={t.priority === 'high' ? 'high' : t.status} /></td>
              <td className="small" style={{ color: t.due_date && t.due_date < today ? '#9b1c3a' : undefined }}>{fmtDate(t.due_date)}</td></tr>)}</tbody></table>}
        </div>}
        {can('questions') && <div className="panel"><h2>Open questions <Link className="small" to="/host/questions">all →</Link></h2>
          {qs.slice(0, 8).map(q => <div key={q.id} style={{ padding: '4px 0', borderTop: '1px solid #eee' }}>{q.title} <span className="small muted">{q.category}</span></div>)}
        </div>}
        {can('guests') && <div className="panel"><h2>Latest replies <Link className="small" to="/host/guests">guest list →</Link></h2>
          {replied.length === 0 ? <p className="muted">No replies yet.</p> : replied.slice(0, 8).map(h => (
            <div key={h.id} style={{ padding: '4px 0', borderTop: '1px solid #eee' }}><b>{h.display_name}</b> <span className="small muted">{fmtDate(h.rsvp_submitted_at)}</span><br />
              <span className="small">{h.guests.map(g => `${g.name ?? '+1'}: ${h.invited_events.map(e => (r => r?.attending === true ? '✓' : r?.attending === null ? '?' : '✗')(g.rsvp_responses.find(r => r.event_key === e))).join('')}`).join(' · ')}</span></div>))}
        </div>}
        {can('guests') && <div className="panel"><h2>Allergies & dietary needs</h2>
          {diets.length === 0 ? <p className="muted">None yet.</p> : diets.map((d, i) => <div key={i} className="small" style={{ padding: '3px 0' }}><b>{d.who}</b>: {d.d}</div>)}
        </div>}
        {can('requests') && <div className="panel"><h2>Recent requests <Link className="small" to="/host/requests">all →</Link></h2>
          {reqs.length === 0 ? <p className="muted">None yet.</p> : reqs.map(r => <div key={r.id} className="small" style={{ padding: '3px 0' }}><span className="pill">{r.kind}</span> {r.body} <span className="muted">— {r.from_name}</span></div>)}
        </div>}
      </div>
    </>
  )
}
