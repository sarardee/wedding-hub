import { useEffect, useMemo, useState } from 'react'
import { EVENT_LABEL, GROUP_LABEL, errText, siteUrl, supabase } from '../lib/supabase'
import { Pill, fmtDate } from './Crud'
import { useHost } from './HostApp'

export type Resp = { guest_id: string; event_key: string; attending: boolean | null }   // null = maybe
export type Person = { id: string; household_id: string; name: string | null; is_plus_one: boolean; relationship: string | null; attend_likelihood: number | null; dietary: string | null; notes: string | null; sort: number; rsvp_responses: Resp[] }
export type Household = {
  id: string; display_name: string; token: string; group_code: 'A' | 'B' | 'C'; invited_events: string[]; email: string | null; phone: string | null
  mailing_address: string | null; side: string | null; notes: string | null; invite_status: string; invite_sent_at: string | null; split_from?: string | null
  invite_opened_at: string | null; rsvp_submitted_at: string | null; rsvp_message: string | null; guests: Person[]
  invite_maybe?: boolean   // a "maybe" invite: held back, not sent with the others
}
type Template = { key: string; label: string; subject: string; greeting: string | null; body: string | null }

const EVENTS = ['ceremony', 'dinner', 'party']
export const inviteLink = (h: Household) => siteUrl(`/i/${h.token}`)

export async function loadHouseholds() {
  const { data, error } = await supabase.from('households')
    .select('*, guests(*, rsvp_responses(*))').order('group_code').order('display_name')
  if (error) throw error
  const hs = data as Household[]
  hs.forEach(h => h.guests.sort((a, b) => Number(a.is_plus_one) - Number(b.is_plus_one) || a.sort - b.sort))
  return hs
}

export function eventCounts(hs: Household[]) {
  return EVENTS.map(ev => {
    let invited = 0, yes = 0, no = 0, maybe = 0
    for (const h of hs) if (h.invited_events.includes(ev)) for (const g of h.guests) {
      invited++
      const r = g.rsvp_responses.find(r => r.event_key === ev)
      if (r?.attending === true) yes++; else if (r?.attending === false) no++; else if (r) maybe++
    }
    return { ev, invited, yes, no, maybe, pending: invited - yes - no - maybe }
  })
}

export default function Guests() {
  const { can } = useHost()
  const write = can('guests', true)
  const [hs, setHs] = useState<Household[]>([])
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [group, setGroup] = useState('')
  const [status, setStatus] = useState('')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState<Household | 'new' | null>(null)
  const [sending, setSending] = useState(false)
  const [templates, setTemplates] = useState(false)
  const [view, setViewState] = useState<'list' | 'sides'>(() => { try { return localStorage.getItem('guests-view') === 'sides' ? 'sides' : 'list' } catch { return 'list' } })
  const setView = (v: 'list' | 'sides') => { setViewState(v); try { localStorage.setItem('guests-view', v) } catch { /* private mode */ } }

  const reload = () => loadHouseholds().then(setHs).catch(e => setErr(errText(e)))
  useEffect(() => { reload() }, [])

  const shown = useMemo(() => hs.filter(h =>
    (!group || h.group_code === group) && (!status || (status === 'maybe' ? !!h.invite_maybe : h.invite_status === status)) &&
    (!q || (h.display_name + ' ' + (h.email ?? '') + ' ' + h.guests.map(g => g.name).join(' ')).toLowerCase().includes(q.toLowerCase()))), [hs, q, group, status])
  const counts = eventCounts(hs)
  const people = hs.reduce((a, h) => a + h.guests.length, 0)
  const selectable = shown.filter(h => !h.invite_maybe)
  const allSel = selectable.length > 0 && selectable.every(h => sel.has(h.id))

  function toggle(id: string) { setSel(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n }) }
  function exportCsv() {
    const rows = [['Invite', 'Group', 'Email', 'Phone', 'Status', 'Guest', 'Plus-one', ...EVENTS.map(e => EVENT_LABEL[e]), 'Dietary', 'Link']]
    for (const h of hs) for (const g of h.guests) rows.push([h.display_name, h.group_code, h.email ?? '', h.phone ?? '', h.invite_status, g.name ?? '(plus-one)', g.is_plus_one ? 'yes' : '',
      ...EVENTS.map(e => !h.invited_events.includes(e) ? '—' : (r => r ? (r.attending === null ? 'maybe' : r.attending ? 'yes' : 'no') : 'pending')(g.rsvp_responses.find(r => r.event_key === e))),
      g.dietary ?? '', inviteLink(h)])
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'guest-list.csv'; a.click()
  }

  return (
    <>
      <h1>Guests & invites</h1>
      <p className="lede">{hs.length} invites · {people} people. Each invite has its own private link; guests only ever see their own invite.</p>
      <div className="stats">
        {counts.map(c => (
          <div className="stat" key={c.ev}><b>{c.yes} <span className="small muted">/ {c.invited}</span></b>
            <span>{EVENT_LABEL[c.ev]}: {c.yes} coming · {c.maybe > 0 && <>{c.maybe} maybe · </>}{c.no} not · {c.pending} waiting</span></div>
        ))}
        <div className="stat"><b>{hs.filter(h => h.invite_status !== 'not_sent').length} <span className="small muted">/ {hs.length}</span></b><span>invites sent</span></div>
        <div className="stat"><b>{hs.filter(h => h.rsvp_submitted_at).length}</b><span>invites replied</span></div>
      </div>
      {err && <div className="msg bad">{err}</div>}
      <div className="toolbar">
        {write && <button className="hbtn primary" onClick={() => setOpen('new')}>+ Add invite</button>}
        {write && <button className="hbtn primary" disabled={!sel.size} onClick={() => setSending(true)}>✉ Send {sel.size || ''} invite{sel.size === 1 ? '' : 's'}</button>}
        <input className="hin" placeholder="Search names or emails…" value={q} onChange={e => setQ(e.target.value)} />
        <select className="hsel" value={group} onChange={e => setGroup(e.target.value)}>
          <option value="">All groups</option>{Object.entries(GROUP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="hsel" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">Any status</option>{['not_sent', 'sent', 'opened', 'responded'].map(s => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}<option value="maybe">maybe (on hold)</option>
        </select>
        <span className="grow" />
        <div className="seg" role="group" aria-label="View">
          <button type="button" className={view === 'list' ? 'on' : ''} aria-pressed={view === 'list'} onClick={() => setView('list')}>List</button>
          <button type="button" className={view === 'sides' ? 'on' : ''} aria-pressed={view === 'sides'} onClick={() => setView('sides')}>By side</button>
        </div>
        {write && <button className="hbtn" onClick={() => setTemplates(true)}>Email wording</button>}
        <button className="hbtn" onClick={exportCsv}>Export CSV</button>
      </div>
      {view === 'sides' ? <SidesView hs={shown} sel={sel} toggle={toggle} onOpen={setOpen} /> : <div className="tablewrap">
        <table className="ht">
          <thead><tr>
            <th><input type="checkbox" aria-label="Select all shown" checked={allSel} title="Select all shown (maybes stay unticked)" onChange={() => setSel(allSel ? new Set() : new Set(selectable.map(h => h.id)))} /></th>
            <th>Invite</th><th>Group</th><th>Email / phone</th><th>Status</th>
            {EVENTS.map(e => <th key={e}>{EVENT_LABEL[e]}</th>)}<th>Dietary</th>
          </tr></thead>
          <tbody>
            {shown.map(h => (
              <tr key={h.id} className="click" onClick={() => setOpen(h)}>
                <td onClick={e => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${h.display_name}`} checked={sel.has(h.id)} onChange={() => toggle(h.id)} /></td>
                <td><b>{h.display_name}</b><div className="small muted">{h.guests.length} {h.guests.length === 1 ? 'person' : 'people'}{h.side ? ` · ${h.side}` : ''}{h.split_from ? ` · own invite, from ${hs.find(o => o.id === h.split_from)?.display_name ?? 'another invite'}` : ''}</div></td>
                <td>{h.group_code}</td>
                <td className="small">{h.email || <span className="muted">no email</span>}{h.phone && <div>{h.phone}</div>}</td>
                <td><Pill v={h.invite_status} />{h.invite_maybe && <> <span className="pill yellow">maybe</span></>}{h.invite_sent_at && <div className="small muted">sent {fmtDate(h.invite_sent_at)}</div>}</td>
                {EVENTS.map(ev => <td key={ev} className="small">{h.invited_events.includes(ev) ? respSummary(h, ev) : <span className="muted">—</span>}</td>)}
                <td className="small">{h.guests.filter(g => g.dietary).map(g => `${g.name ?? '+1'}: ${g.dietary}`).join('; ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
      {open && <HouseholdEditor h={open === 'new' ? null : open} all={hs} write={write} onClose={() => setOpen(null)} onChanged={reload} />}
      {sending && <SendDialog hs={hs.filter(h => sel.has(h.id))} onClose={() => { setSending(false); reload() }} />}
      {templates && <TemplatesDialog onClose={() => setTemplates(false)} />}
    </>
  )
}

// Which column a household goes in: Michael's side on the left, both in the middle, Sara's on the right.
// Sara's parents' friends (side "Rani" or "Stan"/"Stanley") count as Sara's side, with a small tag.
type Side = 'michael' | 'both' | 'sara'
function sideOf(h: Household): { side: Side; via?: string } {
  const s = (h.side ?? '').trim().toLowerCase()
  if (s === 'michael') return { side: 'michael' }
  if (s === 'sara') return { side: 'sara' }
  if (s === 'rani') return { side: 'sara', via: 'Rani' }
  if (s === 'stan' || s === 'stanley') return { side: 'sara', via: 'Stan' }
  if (s === 'both') return { side: 'both' }
  return { side: 'both', via: 'side not set' }
}
const SIDE_TITLE: Record<Side, string> = { michael: 'Michael’s side', both: 'Both of us', sara: 'Sara’s side' }
const GROUP_SHORT: Record<string, string> = { A: 'Ceremony · dinner · party', B: 'Ceremony', C: 'Party only' }

function SidesView({ hs, sel, toggle, onOpen }: { hs: Household[]; sel: Set<string>; toggle: (id: string) => void; onOpen: (h: Household) => void }) {
  const cols: Side[] = ['michael', 'both', 'sara']
  const by = (side: Side) => hs.filter(h => sideOf(h).side === side)
    .sort((a, b) => a.group_code.localeCompare(b.group_code) || a.display_name.localeCompare(b.display_name))
  const ppl = (list: Household[]) => list.reduce((n, h) => n + h.guests.length, 0)
  const total = ppl(hs) || 1
  return (
    <div className="sides-wrap">
      <div className="sides-bar" aria-label="People by side">
        {cols.map(c => { const n = ppl(by(c)); return n ? <div key={c} className={`sb sb-${c}`} style={{ flexGrow: n }} title={`${SIDE_TITLE[c]}: ${n} people`}><b>{n}</b> {SIDE_TITLE[c].replace('’s side', '')}</div> : null })}
      </div>
      <div className="sides">
        {cols.map(c => {
          const list = by(c)
          return (
            <section key={c} className={`side side-${c}`} aria-label={SIDE_TITLE[c]}>
              <h2>{SIDE_TITLE[c]}<span className="small muted"> · {list.length} invite{list.length === 1 ? '' : 's'} · {ppl(list)} people</span></h2>
              {list.map(h => {
                const via = sideOf(h).via
                return (
                  <div key={h.id} className={`hh-card${sel.has(h.id) ? ' sel' : ''}${h.invite_maybe ? ' maybe' : ''}`} role="button" tabIndex={0} onClick={() => onOpen(h)}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(h) } }}>
                    <div className="hh-top">
                      <input type="checkbox" aria-label={`Select ${h.display_name}`} checked={sel.has(h.id)} onClick={e => e.stopPropagation()} onChange={() => toggle(h.id)} />
                      <b>{h.display_name}</b>
                      {h.invite_maybe ? <span className="pill yellow">maybe</span> : <Pill v={h.invite_status} />}
                    </div>
                    <ul className="hh-people">
                      {h.guests.map(g => <li key={g.id} className={g.is_plus_one ? 'plus' : ''}>{g.name || 'guest of their choice'}{g.is_plus_one ? ' (+1)' : ''}</li>)}
                    </ul>
                    <div className="hh-meta small">
                      <span className={`gtag g${h.group_code}`}>{GROUP_SHORT[h.group_code]}</span>
                      {via && <span className="muted">via {via}</span>}
                      {!h.email && <span className="noemail">no email</span>}
                    </div>
                  </div>
                )
              })}
              {!list.length && <p className="small muted">No invites here{hs.length ? ' with these filters' : ''}.</p>}
            </section>
          )
        })}
      </div>
    </div>
  )
}

function respSummary(h: Household, ev: string) {
  const rs = h.guests.map(g => g.rsvp_responses.find(r => r.event_key === ev))
  const yes = rs.filter(r => r?.attending === true).length, no = rs.filter(r => r?.attending === false).length, maybe = rs.filter(r => r && r.attending === null).length
  if (yes + no + maybe === 0) return <span className="muted">waiting</span>
  return <span>{yes > 0 && <span className="pill green">{yes} yes</span>} {maybe > 0 && <span className="pill yellow">{maybe} maybe</span>} {no > 0 && <span className="pill red">{no} no</span>}</span>
}

function HouseholdEditor({ h, all, write, onClose, onChanged }: { h: Household | null; all: Household[]; write: boolean; onClose: () => void; onChanged: () => void }) {
  const [f, setF] = useState(() => h ? { ...h } : { display_name: '', group_code: 'A' as const, invited_events: EVENTS, email: '', phone: '', side: '', mailing_address: '', notes: '' } as any)
  const [people, setPeople] = useState<Partial<Person>[]>(() => h ? h.guests.map(g => ({ ...g })) : [{ name: '', is_plus_one: false, rsvp_responses: [] }])
  const [removed, setRemoved] = useState<string[]>([])
  const [moves, setMoves] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: string, v: any) => setF((p: any) => ({ ...p, [k]: v }))
  const setP = (i: number, patch: Partial<Person>) => setPeople(ps => ps.map((p, j) => j === i ? { ...p, ...patch } : p))

  function setResp(i: number, ev: string, v: string) {
    const p = people[i]
    const others = (p.rsvp_responses ?? []).filter(r => r.event_key !== ev)
    setP(i, { rsvp_responses: v === '' ? others : [...others, { guest_id: p.id!, event_key: ev, attending: v === 'yes' ? true : v === 'maybe' ? null : false }] })
  }

  async function save() {
    setBusy(true); setMsg(null)
    try {
      const hh = { display_name: f.display_name, group_code: f.group_code, invited_events: f.invited_events, email: f.email || null, phone: f.phone || null,
        side: f.side || null, mailing_address: f.mailing_address || null, notes: f.notes || null, invite_maybe: !!f.invite_maybe }
      if (!hh.display_name.trim()) throw new Error('Give the invite a name, e.g. "Rachel & Charlie"')
      let id = h?.id
      if (id) { const { error } = await supabase.from('households').update(hh).eq('id', id); if (error) throw error }
      else { const { data, error } = await supabase.from('households').insert(hh).select('id').single(); if (error) throw error; id = data.id }
      if (removed.length) { const { error } = await supabase.from('guests').delete().in('id', removed); if (error) throw error }
      for (const [i, p] of people.entries()) {
        const row = { household_id: moves[p.id ?? ''] || id, name: p.name || null, is_plus_one: !!p.is_plus_one, relationship: p.relationship || null,
          dietary: p.dietary || null, notes: p.notes || null, sort: i }
        let gid = p.id
        if (gid) { const { error } = await supabase.from('guests').update(row).eq('id', gid); if (error) throw error }
        else { if (!row.name && !row.is_plus_one) continue; const { data, error } = await supabase.from('guests').insert(row).select('id').single(); if (error) throw error; gid = data.id }
        const before = h?.guests.find(g => g.id === gid)?.rsvp_responses ?? []
        const after = p.rsvp_responses ?? []
        const gone = before.filter(b => !after.some(a => a.event_key === b.event_key)).map(b => b.event_key)
        if (gone.length) await supabase.from('rsvp_responses').delete().eq('guest_id', gid).in('event_key', gone)
        if (after.length) { const { error } = await supabase.from('rsvp_responses').upsert(after.map(a => ({ guest_id: gid, event_key: a.event_key, attending: a.attending }))); if (error) throw error }
      }
      onChanged(); onClose()
    } catch (e) { setMsg({ ok: false, t: errText(e) }) }
    setBusy(false)
  }

  async function act(fn: () => PromiseLike<{ error: any }>, ok: string) {
    const { error } = await fn(); if (error) setMsg({ ok: false, t: errText(error) }); else { setMsg({ ok: true, t: ok }); onChanged() }
  }
  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => setMsg({ ok: true, t: 'Link copied.' }))

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} role="dialog" aria-label="Invite">
        <h2>{h ? h.display_name : 'New invite'}</h2>
        {msg && <div className={`msg ${msg.ok ? 'ok' : 'bad'}`}>{msg.t}</div>}
        {h && <div className="panel">
          <div className="row" style={{ marginBottom: 8 }}><Pill v={h.invite_status} />
            <span className="small muted">{h.invite_sent_at ? `sent ${fmtDate(h.invite_sent_at)}` : 'not sent'}{h.invite_opened_at ? ` · opened ${fmtDate(h.invite_opened_at)}` : ''}{h.rsvp_submitted_at ? ` · replied ${fmtDate(h.rsvp_submitted_at)}` : ''}</span></div>
          <div className="small" style={{ wordBreak: 'break-all' }}>{inviteLink(h)}</div>
          <div className="toolbar" style={{ marginTop: 8, marginBottom: 0 }}>
            <button className="hbtn" onClick={() => copy(inviteLink(h))}>Copy link</button>
            <a className="hbtn" href={inviteLink(h)} target="_blank" rel="noopener">Preview as guest ↗</a>
            {write && h.invite_status === 'not_sent' && <button className="hbtn" onClick={() => act(() => supabase.from('households').update({ invite_status: 'sent', invite_sent_at: new Date().toISOString() }).eq('id', h.id), 'Marked as sent.')}>Mark as sent</button>}
            {write && <button className="hbtn" onClick={() => confirm('Make a new link? The old link will stop working.') && act(() => supabase.rpc('host_new_token', { p_household: h.id }), 'New link made.')}>New link</button>}
          </div>
          {h.rsvp_message && <p className="small"><b>Their note:</b> {h.rsvp_message}</p>}
        </div>}

        <label className="field"><span>Invite name (as it appears on the card)</span><input className="hin" disabled={!write} value={f.display_name} onChange={e => set('display_name', e.target.value)} placeholder="Rachel & Charlie" /></label>
        <div className="row">
          <label className="field"><span>Group</span><select className="hsel" disabled={!write} value={f.group_code} onChange={e => {
            const g = e.target.value; set('group_code', g); set('invited_events', g === 'A' ? EVENTS : g === 'B' ? ['ceremony'] : ['party']) }}>
            {Object.entries(GROUP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <div className="field"><span>Invited to</span><div className="row">{EVENTS.map(ev => (
            <label key={ev} className="check" style={{ flex: 'none' }}><input type="checkbox" disabled={!write} checked={f.invited_events.includes(ev)}
              onChange={e => set('invited_events', e.target.checked ? EVENTS.filter(x => x === ev || f.invited_events.includes(x)) : f.invited_events.filter((x: string) => x !== ev))} />{EVENT_LABEL[ev]}</label>))}</div></div>
        </div>
        <div className="row">
          <label className="field"><span>Email</span><input className="hin" type="email" disabled={!write} value={f.email ?? ''} onChange={e => set('email', e.target.value)} /></label>
          <label className="field"><span>Phone</span><input className="hin" disabled={!write} value={f.phone ?? ''} onChange={e => set('phone', e.target.value)} /></label>
        </div>
        <div className="row">
          <label className="field"><span>Side</span><input className="hin" disabled={!write} value={f.side ?? ''} onChange={e => set('side', e.target.value)} /></label>
          <label className="field"><span>Mailing address</span><input className="hin" disabled={!write} value={f.mailing_address ?? ''} onChange={e => set('mailing_address', e.target.value)} /></label>
        </div>
        <label className="check" style={{ margin: '4px 0 10px' }}><input type="checkbox" disabled={!write} checked={!!f.invite_maybe} onChange={e => set('invite_maybe', e.target.checked)} />
          Maybe: hold this invite back (it won’t be sent with the others until you untick this)</label>
        <label className="field"><span>Notes (hosts only)</span><textarea className="hta" disabled={!write} value={f.notes ?? ''} onChange={e => set('notes', e.target.value)} /></label>

        <h3 style={{ margin: '18px 0 6px' }}>People on this invite</h3>
        {people.map((p, i) => (
          <div className="panel" key={p.id ?? `new${i}`} style={{ padding: 12 }}>
            <div className="row">
              <input className="hin" disabled={!write} value={p.name ?? ''} placeholder={p.is_plus_one ? 'Plus-one (name unknown)' : 'Name'} onChange={e => setP(i, { name: e.target.value })} />
              <label className="check" style={{ flex: 'none' }}><input type="checkbox" disabled={!write} checked={!!p.is_plus_one} onChange={e => setP(i, { is_plus_one: e.target.checked })} />plus-one</label>
            </div>
            <div className="row" style={{ marginTop: 6 }}>
              <input className="hin" disabled={!write} value={p.relationship ?? ''} placeholder="Relationship" onChange={e => setP(i, { relationship: e.target.value })} />
              <input className="hin" disabled={!write} value={p.dietary ?? ''} placeholder="Dietary / allergies" onChange={e => setP(i, { dietary: e.target.value })} />
            </div>
            {p.id && <div className="row small" style={{ marginTop: 6 }}>
              {f.invited_events.map((ev: string) => {
                const r = p.rsvp_responses?.find(r => r.event_key === ev)
                return <label key={ev} className="field" style={{ margin: 0 }}><span>{EVENT_LABEL[ev]}</span>
                  <select className="hsel" disabled={!write} value={r ? (r.attending === null ? 'maybe' : r.attending ? 'yes' : 'no') : ''} onChange={e => setResp(i, ev, e.target.value)}>
                    <option value="">waiting</option><option value="yes">coming</option><option value="maybe">maybe</option><option value="no">not coming</option></select></label>
              })}
            </div>}
            {write && <div className="row small" style={{ marginTop: 6 }}>
              {p.id && <select className="hsel" value={moves[p.id] ?? ''} onChange={e => setMoves(m => ({ ...m, [p.id!]: e.target.value }))}>
                <option value="">Keep on this invite</option>
                {all.filter(o => o.id !== h?.id).map(o => <option key={o.id} value={o.id}>Move to: {o.display_name}</option>)}
              </select>}
              <button className="hbtn danger" style={{ flex: 'none' }} onClick={() => { if (p.id) setRemoved(r => [...r, p.id!]); setPeople(ps => ps.filter((_, j) => j !== i)) }}>Remove</button>
            </div>}
          </div>
        ))}
        {write && <button className="hbtn" onClick={() => setPeople(ps => [...ps, { name: '', is_plus_one: false, rsvp_responses: [] }])}>+ Add person</button>}

        <div className="row" style={{ marginTop: 20 }}>
          {write && <button className="hbtn primary" onClick={save} disabled={busy}>Save</button>}
          <button className="hbtn" onClick={onClose}>{write ? 'Cancel' : 'Close'}</button>
          {write && h && <button className="hbtn danger" style={{ marginLeft: 'auto', flex: 'none' }}
            onClick={() => confirm(`Delete the invite for ${h.display_name} and everyone on it?`) && supabase.from('households').delete().eq('id', h.id).then(({ error }) => error ? setMsg({ ok: false, t: errText(error) }) : (onChanged(), onClose()))}>Delete invite</button>}
        </div>
      </div>
    </div>
  )
}

function fill(t: Template | undefined, h: Household) {
  const names = h.guests.map(g => g.name).filter(Boolean).join(' & ') || h.display_name
  const link = inviteLink(h)
  const subject = t?.subject ?? 'Sara & Michael are getting married!'
  const text = `${names},\n\n${t?.greeting ?? ''}\n\n${t?.body ?? ''}\n\nOpen your invitation: ${link}\n\nLove, Sara & Michael`
  return { subject, text, link, names }
}

function SendDialog({ hs, onClose }: { hs: Household[]; onClose: () => void }) {
  const [tpls, setTpls] = useState<Template[]>([])
  const [mode, setMode] = useState<'invite' | 'reminder'>('invite')
  const [results, setResults] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  useEffect(() => { supabase.from('email_templates').select('*').then(({ data }) => setTpls((data ?? []) as Template[])) }, [])
  const tpl = (h: Household) => tpls.find(t => t.key === (mode === 'reminder' ? 'reminder' : h.group_code))
  const held = hs.filter(h => h.invite_maybe)
  const withEmail = hs.filter(h => h.email && !h.invite_maybe)
  const noEmail = hs.filter(h => !h.email && !h.invite_maybe).length

  async function sendAuto() {
    setBusy(true); setMsg(null)
    const { data, error } = await supabase.functions.invoke('send-invites', { body: { household_ids: withEmail.map(h => h.id), template: mode } })
    setBusy(false)
    if (error) {
      let t = errText(error)
      try { const j = await (error as any).context?.json?.(); if (j?.error) t = j.error } catch { /* ignore */ }
      setMsg({ ok: false, t }); return
    }
    setResults(Object.fromEntries((data.results as { id: string; status: string }[]).map(r => [r.id, r.status])))
    setMsg({ ok: true, t: `Sent ${data.sent} of ${withEmail.length}.` })
  }
  async function markSent(h: Household) {
    await supabase.from('households').update({ invite_status: h.invite_status === 'not_sent' ? 'sent' : h.invite_status, invite_sent_at: new Date().toISOString() }).eq('id', h.id)
    setResults(r => ({ ...r, [h.id]: 'marked sent' }))
  }

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} role="dialog" aria-label="Send invites">
        <h2>Send {hs.length} invite{hs.length === 1 ? '' : 's'}</h2>
        <div className="row" style={{ marginBottom: 12 }}>
          <label className="check" style={{ flex: 'none' }}><input type="radio" checked={mode === 'invite'} onChange={() => setMode('invite')} />Invitation</label>
          <label className="check" style={{ flex: 'none' }}><input type="radio" checked={mode === 'reminder'} onChange={() => setMode('reminder')} />RSVP reminder</label>
        </div>
        {msg && <div className={`msg ${msg.ok ? 'ok' : 'bad'}`}>{msg.t}</div>}
        <div className="panel">
          <h2>Option 1 · Send automatically</h2>
          <p className="small muted">Sends a designed email from the website to the {withEmail.length} invite{withEmail.length === 1 ? '' : 's'} with an email address{noEmail ? ` (${noEmail} ${noEmail === 1 ? 'has' : 'have'} no email and ${noEmail === 1 ? 'is' : 'are'} skipped)` : ''}{held.length ? `. ${held.length} marked “maybe” ${held.length === 1 ? 'is' : 'are'} held back` : ''}. Needs the email service set up once.</p>
          <button className="hbtn primary" disabled={busy || !withEmail.length} onClick={sendAuto}>{busy ? 'Sending…' : `Send ${withEmail.length} now`}</button>
        </div>
        <div className="panel">
          <h2>Option 2 · Send them yourself</h2>
          <p className="small muted">Opens your own email app (or copies a text message) with the wording and their personal link filled in. Then tick “sent”.</p>
          {hs.map(h => {
            const m = fill(tpl(h), h)
            return (
              <div key={h.id} className="row small" style={{ borderTop: '1px solid #eee', padding: '8px 0' }}>
                <span style={{ flex: 2 }}><b>{h.display_name}</b><br /><span className="muted">{h.email || h.phone || 'no contact info'}</span></span>
                {h.email && <a className="hbtn" style={{ flex: 'none' }} href={`mailto:${h.email}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.text)}`}>Email</a>}
                <button className="hbtn" style={{ flex: 'none' }} onClick={() => navigator.clipboard.writeText(m.text)}>Copy text</button>
                {results[h.id] ? <span className="pill green" style={{ flex: 'none' }}>{results[h.id]}</span>
                  : <button className="hbtn" style={{ flex: 'none' }} onClick={() => markSent(h)}>Mark sent</button>}
              </div>
            )
          })}
        </div>
        <button className="hbtn" onClick={onClose}>Done</button>
      </div>
    </div>
  )
}

function TemplatesDialog({ onClose }: { onClose: () => void }) {
  const [tpls, setTpls] = useState<Template[]>([])
  const [msg, setMsg] = useState('')
  useEffect(() => { supabase.from('email_templates').select('*').order('key').then(({ data }) => setTpls((data ?? []) as Template[])) }, [])
  const set = (k: string, f: keyof Template, v: string) => setTpls(ts => ts.map(t => t.key === k ? { ...t, [f]: v } : t))
  async function save() {
    for (const t of tpls) { const { error } = await supabase.from('email_templates').update({ subject: t.subject, greeting: t.greeting, body: t.body, updated_at: new Date().toISOString() }).eq('key', t.key); if (error) { setMsg(errText(error)); return } }
    setMsg('Saved.')
  }
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} role="dialog" aria-label="Email wording">
        <h2>Email wording</h2>
        <p className="small muted">Each group gets its own wording. The guest’s names go at the top and their personal invitation button at the bottom automatically.</p>
        {msg && <div className="msg ok">{msg}</div>}
        {tpls.map(t => (
          <div className="panel" key={t.key}>
            <h2>{t.label}</h2>
            <label className="field"><span>Subject</span><input className="hin" value={t.subject} onChange={e => set(t.key, 'subject', e.target.value)} /></label>
            <label className="field"><span>Opening line</span><input className="hin" value={t.greeting ?? ''} onChange={e => set(t.key, 'greeting', e.target.value)} /></label>
            <label className="field"><span>Message</span><textarea className="hta" value={t.body ?? ''} onChange={e => set(t.key, 'body', e.target.value)} /></label>
          </div>
        ))}
        <div className="row"><button className="hbtn primary" onClick={save}>Save</button><button className="hbtn" onClick={onClose}>Close</button></div>
      </div>
    </div>
  )
}
