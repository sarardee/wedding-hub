import { useEffect, useState } from 'react'
import { errText, supabase } from '../lib/supabase'
import { Col, Crud, Row, money, useRows } from './Crud'
import { useHost } from './HostApp'

const sum = (rows: Row[], k: string) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0)

export function Vendors() {
  const cols: Col[] = [
    { key: 'name', label: 'Vendor' },
    { key: 'category', label: 'Category' },
    { key: 'status', label: 'Status', type: 'select', options: ['researching', 'contacted', 'quoted', 'booked', 'paid', 'declined'] },
    { key: 'contact_name', label: 'Contact' },
    { key: 'phone', label: 'Phone' },
    { key: 'email', label: 'Email', list: false },
    { key: 'website', label: 'Website', type: 'url' },
    { key: 'quote', label: 'Quote', type: 'money' },
    { key: 'deposit', label: 'Deposit', type: 'money' },
    { key: 'deposit_due', label: 'Deposit due', type: 'date', list: false },
    { key: 'balance_due', label: 'Balance due', type: 'date' },
    { key: 'notes', label: 'Notes', type: 'textarea' },
  ]
  return <Crud table="vendors" section="vendors" title="Vendors" lede="Everyone you’re talking to, booking or paying." cols={cols}
    order={[['status', true], ['name', true]]} filterKey="status" defaults={{ status: 'researching' }}
    footer={rows => <tr><td colSpan={7}>Total quoted</td><td className="num">{money(sum(rows, 'quote'))}</td><td className="num">{money(sum(rows, 'deposit'))}</td><td colSpan={2} /></tr>} />
}

export function Budget() {
  const cols: Col[] = [
    { key: 'category', label: 'Category' },
    { key: 'item', label: 'Item' },
    { key: 'estimated', label: 'Estimated', type: 'money' },
    { key: 'actual', label: 'Actual', type: 'money' },
    { key: 'paid', label: 'Paid so far', type: 'money' },
    { key: 'owing', label: 'Still owing', type: 'money', form: false, render: r => money(Math.max(0, (r.actual ?? r.estimated ?? 0) - (r.paid ?? 0))) },
    { key: 'due_date', label: 'Due', type: 'date' },
    { key: 'notes', label: 'Notes', type: 'textarea' },
  ]
  return <Crud table="budget_items" section="budget" title="Budget" lede="Estimates, actual costs and what’s been paid. Totals update as you go." cols={cols}
    order={[['category', true], ['sort', true], ['item', true]]}
    footer={rows => {
      const owing = rows.reduce((a, r) => a + Math.max(0, (r.actual ?? r.estimated ?? 0) - (r.paid ?? 0)), 0)
      return <tr><td colSpan={2}>Total</td><td className="num">{money(sum(rows, 'estimated'))}</td><td className="num">{money(sum(rows, 'actual'))}</td><td className="num">{money(sum(rows, 'paid'))}</td><td className="num">{money(owing)}</td><td colSpan={2} /></tr>
    }} />
}

export function Tasks() {
  const cols: Col[] = [
    { key: 'title', label: 'To-do' },
    { key: 'status', label: 'Status', type: 'select', options: ['todo', 'doing', 'waiting', 'done'] },
    { key: 'priority', label: 'Priority', type: 'select', options: ['low', 'normal', 'high'] },
    { key: 'due_date', label: 'Due', type: 'date' },
    { key: 'assignee', label: 'Who' },
    { key: 'category', label: 'Category' },
    { key: 'details', label: 'Details', type: 'textarea' },
  ]
  const today = new Date().toISOString().slice(0, 10)
  return <Crud table="tasks" section="tasks" title="To-dos" cols={cols} order={[['status', false], ['due_date', true], ['created_at', true]]}
    filterKey="status" defaults={{ status: 'todo', priority: 'normal' }}
    rowStyle={r => r.status === 'done' ? { opacity: .5 } : r.due_date && r.due_date < today ? { background: '#fff1f4' } : undefined} />
}

export function Questions() {
  const cols: Col[] = [
    { key: 'title', label: 'Question' },
    { key: 'status', label: 'Status', type: 'select', options: ['open', 'answered', 'dropped'] },
    { key: 'category', label: 'Category' },
    { key: 'owner', label: 'Who’s finding out' },
    { key: 'due_date', label: 'Need by', type: 'date' },
    { key: 'details', label: 'Details', type: 'textarea' },
    { key: 'answer', label: 'Answer', type: 'textarea' },
  ]
  return <Crud table="questions" section="questions" title="Open questions" lede="Things to decide or find out. Record the answer when it’s settled." cols={cols}
    order={[['status', false], ['due_date', true], ['created_at', true]]} filterKey="status" defaults={{ status: 'open' }} />
}

export function Decisions() {
  const cols: Col[] = [
    { key: 'decided_on', label: 'Date', type: 'date' },
    { key: 'title', label: 'Decision' },
    { key: 'detail', label: 'Detail', type: 'textarea' },
    { key: 'category', label: 'Category' },
    { key: 'source', label: 'From', type: 'select', options: [{ value: 'site', label: 'Website' }, { value: 'chat', label: 'Claude chat' }] },
  ]
  return <Crud table="decisions" section="decisions" title="Decisions log"
    lede="Everything you’ve confirmed, in one place. Decisions saved from your Claude chat show up here too." cols={cols}
    order={[['decided_on', false], ['created_at', false]]} filterKey="source" defaults={{ source: 'site', decided_on: new Date().toISOString().slice(0, 10) }} />
}

export function Documents() {
  const { can } = useHost()
  const [busy, setBusy] = useState(false)
  const [key, setKey] = useState(0)
  async function open(path: string) {
    const { data, error } = await supabase.storage.from('documents').createSignedUrl(path, 600)
    if (error) alert(errText(error)); else window.open(data.signedUrl, '_blank')
  }
  async function upload(files: FileList | null) {
    if (!files?.length) return
    setBusy(true)
    for (const f of Array.from(files)) {
      const path = `${crypto.randomUUID()}/${f.name}`
      const up = await supabase.storage.from('documents').upload(path, f)
      if (up.error) { alert(errText(up.error)); continue }
      await supabase.from('documents').insert({ title: f.name.replace(/\.[^.]+$/, ''), storage_path: path })
    }
    setBusy(false); setKey(k => k + 1)
  }
  const cols: Col[] = [
    { key: 'title', label: 'Document' },
    { key: 'category', label: 'Category', type: 'select', options: ['Contract', 'Receipt', 'Quote', 'Inspiration', 'Planning', 'Other'] },
    { key: 'url', label: 'Link', type: 'url', help: 'A Google Drive, Docs or any other link' },
    { key: 'file', label: 'File', form: false, render: r => r.storage_path ? <button className="hbtn" onClick={e => { e.stopPropagation(); open(r.storage_path) }}>Open file</button> : '' },
    { key: 'notes', label: 'Notes', type: 'textarea' },
  ]
  return <Crud key={key} table="documents" section="documents" title="Documents" lede="Contracts, receipts, quotes and links, all in one place." cols={cols}
    order={[['category', true], ['title', true]]} filterKey="category"
    toolbar={can('documents', true) && <label className="hbtn">{busy ? 'Uploading…' : '⬆ Upload files'}<input type="file" multiple hidden onChange={e => upload(e.target.files)} /></label>} />
}

export function Schedule() {
  const eventCols: Col[] = [
    { key: 'key', label: 'Key', help: 'ceremony, dinner or party (used to match invites)' },
    { key: 'name', label: 'Name shown to guests' },
    { key: 'time_label', label: 'Time shown' },
    { key: 'starts_at', label: 'Starts at (for countdown)', list: false },
    { key: 'venue_name', label: 'Venue' },
    { key: 'address', label: 'Address', type: 'textarea' },
    { key: 'maps_query', label: 'Maps search text', list: false, help: 'Only used when there is no address. The map buttons always search the address above.' },
    { key: 'address_after_rsvp', label: 'Hide address until RSVP', type: 'bool', help: 'Only guests who have replied see the address' },
    { key: 'description', label: 'Description', type: 'textarea', list: false },
    { key: 'sort', label: 'Order', type: 'number', list: false },
  ]
  const tlCols: Col[] = [
    { key: 'time_label', label: 'Time' },
    { key: 'start_time', label: 'Sort time', type: 'time', list: false },
    { key: 'title', label: 'What happens' },
    { key: 'location', label: 'Where' },
    { key: 'audience', label: 'Who sees it', type: 'select', options: [{ value: 'hosts', label: 'Hosts only (run of show)' }, { value: 'guests', label: 'Guests (after RSVP)' }] },
    { key: 'event_key', label: 'Guests invited to', type: 'select', options: [{ value: 'ceremony', label: 'Ceremony' }, { value: 'dinner', label: 'Dinner' }, { value: 'party', label: 'Party' }], help: 'For guest items: only guests invited to this event see it' },
    { key: 'who', label: 'Who’s involved' },
    { key: 'confirmed', label: 'Confirmed', type: 'bool' },
    { key: 'description', label: 'Description', type: 'textarea', list: false },
    { key: 'sort', label: 'Order', type: 'number', list: false },
  ]
  return <>
    <Crud table="events" section="schedule" title="Events" keyField="key" lede="The three parts guests are invited to. Add the Angus House address here once it’s confirmed."
      cols={eventCols} order={[['sort', true]]} pickTitle={r => r.name} />
    <div style={{ height: 30 }} />
    <Crud table="timeline_items" section="schedule" title="Day timeline"
      lede="Hosts-only items are your run of show. Guest items appear on each guest’s schedule after they RSVP, filtered by what they’re invited to."
      cols={tlCols} order={[['audience', false], ['start_time', true], ['sort', true]]} filterKey="audience" defaults={{ audience: 'hosts' }} />
  </>
}

export function Content() {
  const cols: Col[] = [
    { key: 'section', label: 'Section', type: 'select', options: [
      { value: 'dress_code', label: 'What to wear' }, { value: 'faq', label: 'Good to know (FAQ)' }, { value: 'gifts', label: 'Gifts' },
      { value: 'details', label: 'Details' }, { value: 'travel', label: 'Travel' }, { value: 'stay', label: 'Where to stay' }, { value: 'other', label: 'Other' }] },
    { key: 'title', label: 'Title / question' },
    { key: 'body', label: 'Text', type: 'textarea' },
    { key: 'unlock', label: 'Visible', type: 'select', options: [{ value: 'always', label: 'Always' }, { value: 'after_rsvp', label: 'After RSVP' }] },
    { key: 'event_keys', label: 'Only for guests invited to', type: 'tags', help: 'Leave blank for everyone, or e.g. "dinner" or "ceremony, party"' },
    { key: 'groups', label: 'Only for groups', type: 'tags', help: 'Leave blank for everyone, or e.g. "B" or "A, B"' },
    { key: 'published', label: 'Published', type: 'bool', help: 'Show this on the guest website' },
    { key: 'sort', label: 'Order', type: 'number', list: false },
  ]
  return <Crud table="guest_content" section="content" title="Guest website" lede="Everything guests read: dress code, FAQs, gifts. Choose who sees each item and whether it unlocks after they RSVP."
    cols={cols} order={[['sort', true], ['title', true]]} filterKey="section" defaults={{ section: 'faq', unlock: 'after_rsvp', published: true, sort: 50 }}
    rowStyle={r => r.published ? undefined : { opacity: .5 }} />
}

export function SettingsPage() {
  const { can } = useHost()
  const write = can('content', true)
  const { rows, reload } = useRows<Row>('settings', [['key', true]])
  const [vals, setVals] = useState<Record<string, any>>({})
  const [msg, setMsg] = useState('')
  useEffect(() => setVals(Object.fromEntries(rows.map(r => [r.key, r.value]))), [rows])
  async function save() {
    for (const r of rows) {
      if (JSON.stringify(vals[r.key]) !== JSON.stringify(r.value)) {
        const { error } = await supabase.from('settings').update({ value: vals[r.key], updated_at: new Date().toISOString() }).eq('key', r.key)
        if (error) { setMsg(errText(error)); return }
      }
    }
    setMsg('Saved.'); reload()
  }
  return (
    <div className="panel" style={{ marginTop: 30 }}>
      <h2>Website settings</h2>
      {msg && <div className="msg ok">{msg}</div>}
      <div className="grid2">
        {rows.filter(r => r.key !== 'etransfer_email').map(r => (
          <label className="field" key={r.key}>
            <span>{r.description || r.key}{r.is_public ? '' : ' (private)'}</span>
            {typeof r.value === 'boolean'
              ? <label className="check"><input type="checkbox" disabled={!write} checked={!!vals[r.key]} onChange={e => setVals(v => ({ ...v, [r.key]: e.target.checked }))} /> On</label>
              : <input className="hin" disabled={!write} value={vals[r.key] ?? ''} onChange={e => setVals(v => ({ ...v, [r.key]: e.target.value }))} />}
          </label>
        ))}
      </div>
      {write && <button className="hbtn primary" onClick={save}>Save settings</button>}
    </div>
  )
}
