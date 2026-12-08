import { useEffect, useMemo, useState } from 'react'
import { errText, supabase } from '../lib/supabase'
import { Household, Person, loadHouseholds } from './Guests'
import { useHost } from './HostApp'

type Table = { id: string; name: string; capacity: number; notes: string | null; sort: number }

/** Dinner seating: drag a guest onto a table (or tap a guest, then tap a table). */
export default function Seating() {
  const { can } = useHost()
  const write = can('seating', true)
  const [tables, setTables] = useState<Table[]>([])
  const [seats, setSeats] = useState<Record<string, string>>({})
  const [hs, setHs] = useState<Household[]>([])
  const [who, setWho] = useState<'coming' | 'invited'>('invited')
  const [picked, setPicked] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [err, setErr] = useState('')

  async function reload() {
    const [t, s, h] = await Promise.all([
      supabase.from('seating_tables').select('*').order('sort').order('name'),
      supabase.from('seat_assignments').select('*'),
      loadHouseholds().catch(e => { setErr(errText(e)); return [] as Household[] }),
    ])
    setTables((t.data ?? []) as Table[])
    setSeats(Object.fromEntries((s.data ?? []).map((r: any) => [r.guest_id, r.table_id])))
    setHs(h)
  }
  useEffect(() => { reload() }, [])

  const people = useMemo(() => hs.filter(h => h.invited_events.includes('dinner')).flatMap(h => h.guests
    .filter(g => who === 'invited' ? g.rsvp_responses.find(r => r.event_key === 'dinner')?.attending !== false : g.rsvp_responses.find(r => r.event_key === 'dinner')?.attending)
    .map(g => ({ ...g, house: h.display_name }))), [hs, who])
  const byId = useMemo(() => Object.fromEntries(hs.flatMap(h => h.guests.map(g => [g.id, { ...g, house: h.display_name }]))), [hs])
  const unseated = people.filter(p => !seats[p.id])
  const label = (p: Person & { house: string }) => p.name ?? `${p.house} (+1)`

  async function assign(guestId: string, tableId: string | null) {
    if (!write) return
    setSeats(s => { const n = { ...s }; if (tableId) n[guestId] = tableId; else delete n[guestId]; return n })
    const res = tableId
      ? await supabase.from('seat_assignments').upsert({ guest_id: guestId, table_id: tableId })
      : await supabase.from('seat_assignments').delete().eq('guest_id', guestId)
    if (res.error) { setErr(errText(res.error)); reload() }
    setPicked(null)
  }
  async function addTable() {
    const name = prompt('Table name', `Table ${tables.length + 1}`); if (!name) return
    const cap = Number(prompt('How many seats?', '8')) || 8
    const { error } = await supabase.from('seating_tables').insert({ name, capacity: cap, sort: tables.length + 1 })
    if (error) setErr(errText(error)); reload()
  }
  async function editTable(t: Table) {
    const name = prompt('Table name (leave empty to delete the table)', t.name)
    if (name === null) return
    if (name === '') { if (confirm(`Delete ${t.name}? Guests go back to unseated.`)) await supabase.from('seating_tables').delete().eq('id', t.id) }
    else { const cap = Number(prompt('Seats', String(t.capacity))) || t.capacity; await supabase.from('seating_tables').update({ name, capacity: cap }).eq('id', t.id) }
    reload()
  }

  const Chip = ({ id }: { id: string }) => {
    const p = byId[id]; if (!p) return null
    return <span className={`chip ${picked === id ? 'sel' : ''}`} draggable={write} title={p.dietary ? `Dietary: ${p.dietary}` : p.house}
      onDragStart={e => e.dataTransfer.setData('text/plain', id)} onClick={() => write && setPicked(picked === id ? null : id)}>
      {label(p)}{p.dietary && ' ⚠'}{seats[id] && write && <button aria-label={`Unseat ${label(p)}`} onClick={e => { e.stopPropagation(); assign(id, null) }}>×</button>}
    </span>
  }
  const dropProps = (tableId: string | null) => ({
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setOver(tableId ?? 'none') },
    onDragLeave: () => setOver(null),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(null); assign(e.dataTransfer.getData('text/plain'), tableId) },
    onClick: () => picked && assign(picked, tableId),
  })

  return (
    <>
      <h1>Seating</h1>
      <p className="lede">Dinner guests only. Drag a name onto a table, or tap a name and then a table. ⚠ marks a dietary need.</p>
      {err && <div className="msg bad">{err}</div>}
      <div className="toolbar">
        {write && <button className="hbtn primary" onClick={addTable}>+ Add table</button>}
        <select className="hsel" value={who} onChange={e => setWho(e.target.value as any)}>
          <option value="invited">Everyone invited to dinner (minus “no”s)</option><option value="coming">Only confirmed “yes”</option>
        </select>
        <span className="grow" />
        <span className="muted small">{people.length - unseated.length} seated · {unseated.length} to place</span>
        <button className="hbtn" onClick={() => window.print()}>Print</button>
      </div>
      <div className={`panel ${over === 'none' ? 'drop' : ''}`} {...dropProps(null)}>
        <h2>Not seated yet ({unseated.length})</h2>
        {unseated.length ? unseated.map(p => <Chip key={p.id} id={p.id} />) : <span className="muted">Everyone has a seat 🎉</span>}
      </div>
      <div className="seat-board">
        {tables.map(t => {
          const at = Object.entries(seats).filter(([, tid]) => tid === t.id).map(([g]) => g)
          return (
            <div key={t.id} className={`seat-table ${over === t.id ? 'drop' : ''}`} {...dropProps(t.id)}>
              <h3><span>{t.name}</span><span className={at.length > t.capacity ? 'pill red' : 'pill'}>{at.length}/{t.capacity}</span></h3>
              {at.map(g => <Chip key={g} id={g} />)}
              {write && <div><button className="hbtn small" style={{ marginTop: 8, padding: '2px 8px' }} onClick={e => { e.stopPropagation(); editTable(t) }}>Edit</button></div>}
            </div>
          )
        })}
      </div>
    </>
  )
}
