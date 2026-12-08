import { ReactNode, useCallback, useEffect, useMemo, useState } from 'react'
import { errText, supabase } from '../lib/supabase'
import { useHost } from './HostApp'

export type Opt = string | { value: string; label: string }
export type Col = {
  key: string
  label: string
  type?: 'text' | 'textarea' | 'select' | 'date' | 'number' | 'money' | 'bool' | 'tags' | 'time' | 'url' | 'json'
  options?: Opt[]
  list?: boolean          // show as a table column (default true)
  form?: boolean          // show in the editor (default true)
  render?: (row: any) => ReactNode
  help?: string
}
export type Row = Record<string, any>

const optVal = (o: Opt) => typeof o === 'string' ? o : o.value
const optLabel = (o: Opt) => typeof o === 'string' ? o : o.label

export const STATUS_COLOR: Record<string, string> = {
  done: 'green', booked: 'green', paid: 'green', answered: 'green', yes: 'green', responded: 'green',
  doing: 'blue', quoted: 'blue', considering: 'blue', opened: 'blue', sent: 'yellow',
  waiting: 'yellow', contacted: 'yellow', new: 'yellow', open: 'yellow', high: 'red',
  declined: 'red', no: 'red', dropped: 'gray', researching: 'gray', todo: 'gray', not_sent: 'gray', low: 'gray',
}
export const Pill = ({ v }: { v: string | null | undefined }) => v ? <span className={`pill ${STATUS_COLOR[v] ?? ''}`}>{v.replace('_', ' ')}</span> : null
export const money = (n: number | null | undefined) => n == null ? '' : n.toLocaleString('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 })
export const fmtDate = (d: string | null | undefined) => d ? new Date(d.length <= 10 ? d + 'T12:00:00' : d).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }) : ''

function cell(c: Col, row: Row): ReactNode {
  if (c.render) return c.render(row)
  const v = row[c.key]
  if (v == null || v === '') return ''
  switch (c.type) {
    case 'money': return money(v)
    case 'date': return fmtDate(v)
    case 'bool': return v ? '✓' : ''
    case 'tags': return Array.isArray(v) ? v.join(', ') : ''
    case 'url': return <a href={v} target="_blank" rel="noopener" onClick={e => e.stopPropagation()}>open ↗</a>
    case 'select': return c.key === 'status' || c.key === 'priority' ? <Pill v={v} /> : optLabel(c.options?.find(o => optVal(o) === v) ?? v)
    case 'textarea': return <span className="muted">{String(v).slice(0, 90)}{String(v).length > 90 ? '…' : ''}</span>
    case 'json': return JSON.stringify(v)
    default: return String(v)
  }
}

export function Field({ c, value, onChange, disabled }: { c: Col; value: any; onChange: (v: any) => void; disabled?: boolean }) {
  const common = { disabled, 'aria-label': c.label }
  let input: ReactNode
  switch (c.type) {
    case 'textarea': input = <textarea className="hta" {...common} value={value ?? ''} onChange={e => onChange(e.target.value)} />; break
    case 'select': input = <select className="hsel" {...common} value={value ?? ''} onChange={e => onChange(e.target.value || null)}>
      <option value="">—</option>{c.options?.map(o => <option key={optVal(o)} value={optVal(o)}>{optLabel(o)}</option>)}</select>; break
    case 'bool': input = <label className="check"><input type="checkbox" {...common} checked={!!value} onChange={e => onChange(e.target.checked)} /> {c.help ?? 'Yes'}</label>; break
    case 'number': case 'money': input = <input className="hin" type="number" step="any" {...common} value={value ?? ''} onChange={e => onChange(e.target.value === '' ? null : Number(e.target.value))} />; break
    case 'date': input = <input className="hin" type="date" {...common} value={value ?? ''} onChange={e => onChange(e.target.value || null)} />; break
    case 'time': input = <input className="hin" type="time" {...common} value={value?.slice(0, 5) ?? ''} onChange={e => onChange(e.target.value || null)} />; break
    case 'tags': input = <input className="hin" {...common} value={Array.isArray(value) ? value.join(', ') : ''} placeholder="comma, separated"
      onChange={e => { const a = e.target.value.split(',').map(s => s.trim()).filter(Boolean); onChange(a.length ? a : null) }} />; break
    case 'json': input = <input className="hin" {...common} value={JSON.stringify(value ?? null)} onChange={e => { try { onChange(JSON.parse(e.target.value)) } catch { /* keep typing */ } }} />; break
    default: input = <input className="hin" type={c.type === 'url' ? 'url' : 'text'} {...common} value={value ?? ''} onChange={e => onChange(e.target.value)} />
  }
  return <label className="field"><span>{c.label}</span>{input}{c.help && c.type !== 'bool' && <small className="muted">{c.help}</small>}</label>
}

export function Editor({ title, cols, row, onClose, onSave, onDelete, readOnly, children }: {
  title: string; cols: Col[]; row: Row; onClose: () => void; onSave: (r: Row) => Promise<string | null>
  onDelete?: () => Promise<string | null>; readOnly?: boolean; children?: ReactNode
}) {
  const [r, setR] = useState<Row>(row)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => setR(row), [row])
  async function save() { setBusy(true); const e = await onSave(r); setBusy(false); if (e) setErr(e); else onClose() }
  async function del() { if (!onDelete || !confirm('Delete this? This can’t be undone.')) return; setBusy(true); const e = await onDelete(); setBusy(false); if (e) setErr(e); else onClose() }
  return (
    <div className="modal-bg" onClick={onClose} onKeyDown={e => e.key === 'Escape' && onClose()}>
      <div className="modal" onClick={e => e.stopPropagation()} role="dialog" aria-label={title}>
        <h2>{title}</h2>
        {err && <div className="msg bad">{err}</div>}
        {cols.filter(c => c.form !== false).map(c => <Field key={c.key} c={c} value={r[c.key]} disabled={readOnly} onChange={v => setR(p => ({ ...p, [c.key]: v }))} />)}
        {children}
        <div className="row" style={{ marginTop: 16 }}>
          {!readOnly && <button className="hbtn primary" onClick={save} disabled={busy}>Save</button>}
          <button className="hbtn" onClick={onClose}>{readOnly ? 'Close' : 'Cancel'}</button>
          {!readOnly && onDelete && row.id && <button className="hbtn danger" onClick={del} disabled={busy} style={{ marginLeft: 'auto', flex: 'none' }}>Delete</button>}
        </div>
      </div>
    </div>
  )
}

/** Loads all rows of a table the host may see. */
export function useRows<T = Row>(table: string, order: [string, boolean][] = [['created_at', true]], select = '*') {
  const [rows, setRows] = useState<T[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const reload = useCallback(async () => {
    let q = supabase.from(table).select(select)
    for (const [col, asc] of order) q = q.order(col, { ascending: asc, nullsFirst: false })
    const { data, error } = await q
    if (error) setError(errText(error)); else { setRows(data as T[]); setError('') }
    setLoading(false)
  }, [table, select, JSON.stringify(order)])
  useEffect(() => { reload() }, [reload])
  return { rows, setRows, loading, error, reload }
}

export function Crud({ table, section, title, lede, cols, order, defaults = {}, filterKey, footer, rowStyle, toolbar, keyField = 'id', pickTitle }: {
  table: string; section: string; title: string; lede?: ReactNode; cols: Col[]; order?: [string, boolean][]; defaults?: Row
  filterKey?: string; footer?: (rows: Row[]) => ReactNode; rowStyle?: (r: Row) => React.CSSProperties | undefined
  toolbar?: ReactNode; keyField?: string; pickTitle?: (r: Row) => string
}) {
  const { can } = useHost()
  const write = can(section, true)
  const { rows, loading, error, reload } = useRows(table, order)
  const [edit, setEdit] = useState<Row | null>(null)
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('')
  const fcol = cols.find(c => c.key === filterKey)

  const shown = useMemo(() => rows.filter(r =>
    (!filter || r[filterKey!] === filter) &&
    (!q || JSON.stringify(r).toLowerCase().includes(q.toLowerCase()))), [rows, q, filter, filterKey])

  async function save(r: Row) {
    const clean: Row = {}
    for (const c of cols) if (c.form !== false && c.key in r) clean[c.key] = r[c.key] === '' ? null : r[c.key]
    if ('status' in clean && table === 'tasks') clean.completed_at = clean.status === 'done' ? (r.completed_at ?? new Date().toISOString()) : null
    if ('status' in clean && table === 'questions') clean.resolved_at = clean.status !== 'open' ? (r.resolved_at ?? new Date().toISOString()) : null
    const res = r[keyField] && !r.__new
      ? await supabase.from(table).update(clean).eq(keyField, r[keyField])
      : await supabase.from(table).insert(clean)
    if (res.error) return errText(res.error)
    reload(); return null
  }
  async function del(r: Row) {
    const { error } = await supabase.from(table).delete().eq(keyField, r[keyField])
    if (error) return errText(error)
    reload(); return null
  }

  return (
    <>
      <h1>{title}</h1>
      {lede && <p className="lede">{lede}</p>}
      <div className="toolbar">
        {write && <button className="hbtn primary" onClick={() => setEdit({ ...defaults, __new: true })}>+ Add</button>}
        <input className="hin" placeholder="Search…" value={q} onChange={e => setQ(e.target.value)} />
        {fcol && <select className="hsel" value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="">All {fcol.label.toLowerCase()}</option>
          {fcol.options?.map(o => <option key={optVal(o)} value={optVal(o)}>{optLabel(o)}</option>)}
        </select>}
        <span className="grow" />
        {toolbar}
        <span className="muted small">{shown.length} of {rows.length}</span>
      </div>
      {error && <div className="msg bad">{error}</div>}
      <div className="tablewrap">
        <table className="ht">
          <thead><tr>{cols.filter(c => c.list !== false).map(c => <th key={c.key} className={c.type === 'money' || c.type === 'number' ? 'num' : ''}>{c.label}</th>)}</tr></thead>
          <tbody>
            {loading ? <tr><td colSpan={99} className="muted">Loading…</td></tr>
              : shown.length === 0 ? <tr><td colSpan={99} className="muted">Nothing here yet.</td></tr>
              : shown.map(r => (
                <tr key={r[keyField]} className="click" style={rowStyle?.(r)} onClick={() => setEdit(r)}>
                  {cols.filter(c => c.list !== false).map(c => <td key={c.key} className={c.type === 'money' || c.type === 'number' ? 'num' : ''}>{cell(c, r)}</td>)}
                </tr>))}
          </tbody>
          {footer && shown.length > 0 && <tfoot>{footer(shown)}</tfoot>}
        </table>
      </div>
      {edit && <Editor title={edit.__new ? `New ${title.toLowerCase().replace(/s$/, '')}` : (pickTitle?.(edit) ?? edit.title ?? edit.name ?? edit.item ?? 'Edit')}
        cols={cols} row={edit} readOnly={!write} onClose={() => setEdit(null)} onSave={save} onDelete={() => del(edit)} />}
    </>
  )
}
