import { useEffect, useState } from 'react'
import { errText, supabase } from '../lib/supabase'
import { useHost } from './HostApp'

type Update = { id: string; subject: string; body: string; audience: string; show_on_site: boolean; emailed_at: string | null; email_count: number; created_at: string; created_by: string | null }

export const AUDIENCES: [string, string][] = [
  ['all', 'Everyone'],
  ['group:A', 'Group A (ceremony, dinner & party)'],
  ['group:B', 'Group B (ceremony & party)'],
  ['group:C', 'Group C (party only)'],
  ['event:ceremony', 'Everyone coming to the ceremony'],
  ['event:dinner', 'Everyone coming to dinner'],
  ['event:party', 'Everyone coming to the party'],
  ['status:no_reply', 'Haven’t replied yet'],
  ['status:maybe', 'Still on “maybe”'],
  ['status:coming', 'Said yes to something'],
]
const audienceName = (a: string) => AUDIENCES.find(x => x[0] === a)?.[1] ?? a
const when = (iso: string) => new Date(iso).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const fnError = async (error: unknown) => {
  let t = errText(error as Error)
  try { const j = await (error as { context?: { json?: () => Promise<{ error?: string }> } }).context?.json?.(); if (j?.error) t = j.error } catch { /* ignore */ }
  return t
}

/** Write an update for guests: email it and/or show it as a banner on their wedding page. Plus RSVP alerts for the couple. */
export default function Updates() {
  const { me, can } = useHost()
  const write = can('guests', true)
  const [list, setList] = useState<Update[]>([])
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [audience, setAudience] = useState('all')
  const [onSite, setOnSite] = useState(true)
  const [email, setEmail] = useState(true)
  const [reach, setReach] = useState<{ households: number; with_email: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const [preview, setPreview] = useState(false)

  const load = () => supabase.from('announcements').select('*').order('created_at', { ascending: false }).then(({ data }) => setList((data ?? []) as Update[]))
  useEffect(() => { load() }, [])
  useEffect(() => {
    setReach(null)
    supabase.rpc('host_announcement_reach', { p_audience: audience }).then(({ data }) => setReach(data as typeof reach))
  }, [audience])

  async function post() {
    if (!subject.trim() || !body.trim()) { setMsg({ ok: false, t: 'Add a subject and a message first.' }); return }
    if (!onSite && !email) { setMsg({ ok: false, t: 'Choose at least one: show it on the website, or email it.' }); return }
    if (email && !confirm(`Email “${subject.trim()}” to ${reach?.with_email ?? 'the'} invite${reach?.with_email === 1 ? '' : 's'} in “${audienceName(audience)}”?`)) return
    setBusy(true); setMsg(null)
    const { data: a, error } = await supabase.from('announcements')
      .insert({ subject: subject.trim(), body: body.trim(), audience, show_on_site: onSite, created_by: me.display_name || me.email })
      .select().single()
    if (error) { setBusy(false); setMsg({ ok: false, t: errText(error) }); return }
    let t = onSite ? 'Posted on the guest website.' : 'Saved.'
    let ok = true
    if (email) {
      const { data, error: e2 } = await supabase.functions.invoke('send-invites', { body: { announcement_id: a.id } })
      if (e2) { ok = false; t += ` Email didn’t go out: ${await fnError(e2)}` }
      else t += ` Emailed ${data.sent} invite${data.sent === 1 ? '' : 's'}.${data.no_email ? ` ${data.no_email} had no email address.` : ''}${data.failed ? ` ${data.failed} failed.` : ''}`
    }
    setBusy(false); setMsg({ ok, t })
    setSubject(''); setBody(''); setPreview(false); load()
  }

  async function toggleSite(u: Update) {
    await supabase.from('announcements').update({ show_on_site: !u.show_on_site }).eq('id', u.id); load()
  }
  async function resend(u: Update) {
    if (!confirm(`Email “${u.subject}” again to “${audienceName(u.audience)}”? People who already got it will get it twice.`)) return
    const { data, error } = await supabase.functions.invoke('send-invites', { body: { announcement_id: u.id } })
    setMsg(error ? { ok: false, t: await fnError(error) } : { ok: true, t: `Emailed ${data.sent}.${data.no_email ? ` ${data.no_email} had no email address.` : ''}` })
    load()
  }
  async function remove(u: Update) {
    if (!confirm(`Delete “${u.subject}”? It disappears from the guest website. Emails already sent can’t be unsent.`)) return
    await supabase.from('announcements').delete().eq('id', u.id); load()
  }

  return (
    <div>
      <h1>Updates for guests</h1>
      <p className="muted" style={{ margin: '0 0 16px' }}>Send news like parking details, a time change or a reminder to bring a jacket. Guests get it by email, as a banner on their wedding page, or both.</p>
      {msg && <div className={`msg ${msg.ok ? 'ok' : 'bad'}`}>{msg.t}</div>}

      {write && <div className="panel">
        <h2>New update</h2>
        <label className="field"><span>Subject</span>
          <input className="hin" value={subject} onChange={e => setSubject(e.target.value)} maxLength={150} placeholder="e.g. Parking at the Angus House" />
        </label>
        <label className="field"><span>Message</span>
          <textarea className="hta" style={{ minHeight: 130 }} value={body} onChange={e => setBody(e.target.value)} maxLength={5000}
            placeholder={'e.g. There’s free parking on the side streets around the Angus House. Please don’t park in the neighbours’ driveways.\n\nSee you soon!'} />
          <small className="muted">Leave an empty line between paragraphs. Each guest’s email ends with a button to their own wedding page.</small>
        </label>
        <div className="grid2">
          <label className="field"><span>Who is it for?</span>
            <select className="hin" value={audience} onChange={e => setAudience(e.target.value)}>
              {AUDIENCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <small className="muted">{reach ? `${reach.households} invite${reach.households === 1 ? '' : 's'}, ${reach.with_email} with an email address` : 'Counting…'}</small>
          </label>
          <div className="field"><span>How?</span>
            <label className="check"><input type="checkbox" checked={onSite} onChange={e => setOnSite(e.target.checked)} />Show as a banner on their wedding page</label>
            <label className="check"><input type="checkbox" checked={email} onChange={e => setEmail(e.target.checked)} />Email it{reach ? ` (${reach.with_email})` : ''}</label>
          </div>
        </div>
        {email && reach && reach.with_email < reach.households && <p className="small" style={{ background: '#fbf3dd', borderRadius: 8, padding: '8px 10px' }}>
          {reach.households - reach.with_email} of these invites have no email yet. Guests can add one when they RSVP, or you can add it on the Guests page.
          For the rest, the banner on their page still works, or use <b>Copy message</b> to text it.
        </p>}
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="hbtn primary" style={{ flex: 'none' }} disabled={busy || !subject.trim() || !body.trim()} onClick={post}>{busy ? 'Posting…' : email ? 'Post & email' : 'Post update'}</button>
          <button className="hbtn" style={{ flex: 'none' }} disabled={!subject.trim() || !body.trim()} onClick={() => setPreview(p => !p)}>{preview ? 'Hide preview' : 'Preview'}</button>
          <button className="hbtn" style={{ flex: 'none' }} disabled={!body.trim()} onClick={() => navigator.clipboard.writeText(`${subject.trim()}\n\n${body.trim()}\n\n– Sara & Michael`)}>Copy message</button>
        </div>
        {preview && <div className="upd-preview">
          <p className="up-dear">dear rani & max,</p>
          <p className="up-subj">{subject}</p>
          {body.split(/\n{2,}/).map((p, i) => <p key={i} className="up-p">{p}</p>)}
          <span className="up-btn">Open your wedding page</span>
        </div>}
      </div>}

      <div className="panel">
        <h2>Sent & posted</h2>
        {!list.length && <p className="muted small">Nothing yet.</p>}
        {list.map(u => (
          <div key={u.id} className="upd-row">
            <div style={{ flex: 1, minWidth: 0 }}>
              <b>{u.subject}</b>
              <div className="small muted">{when(u.created_at)} · {audienceName(u.audience)}{u.created_by ? ` · by ${u.created_by}` : ''}</div>
              <div className="small" style={{ whiteSpace: 'pre-line', marginTop: 4 }}>{u.body.length > 220 ? u.body.slice(0, 220) + '…' : u.body}</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                <span className={`pill ${u.show_on_site ? 'green' : ''}`}>{u.show_on_site ? 'On website' : 'Hidden from website'}</span>
                <span className={`pill ${u.email_count ? 'green' : ''}`}>{u.email_count ? `Emailed ${u.email_count}${u.emailed_at ? ` · ${when(u.emailed_at)}` : ''}` : 'Not emailed'}</span>
              </div>
            </div>
            {write && <div className="upd-acts">
              <button className="hbtn" onClick={() => toggleSite(u)}>{u.show_on_site ? 'Hide from website' : 'Show on website'}</button>
              <button className="hbtn" onClick={() => resend(u)}>{u.email_count ? 'Email again' : 'Email it'}</button>
              <button className="hbtn" onClick={() => remove(u)}>Delete</button>
            </div>}
          </div>
        ))}
      </div>

      {can('content', true) && <RsvpAlerts />}
    </div>
  )
}

/** When someone RSVPs: email the couple right away, once a day, or not at all. */
function RsvpAlerts() {
  const [mode, setMode] = useState('instant')
  const [to, setTo] = useState('')
  const [saved, setSaved] = useState({ mode: 'instant', to: '' })
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    supabase.from('settings').select('key,value').in('key', ['rsvp_alerts', 'rsvp_alert_emails']).then(({ data }) => {
      const m = String(data?.find(r => r.key === 'rsvp_alerts')?.value ?? 'instant'), t = String(data?.find(r => r.key === 'rsvp_alert_emails')?.value ?? '')
      setMode(m); setTo(t); setSaved({ mode: m, to: t })
    })
  }, [])
  async function save() {
    setBusy(true); setMsg(null)
    const r1 = await supabase.from('settings').update({ value: mode, updated_at: new Date().toISOString() }).eq('key', 'rsvp_alerts')
    const r2 = await supabase.from('settings').update({ value: to.trim(), updated_at: new Date().toISOString() }).eq('key', 'rsvp_alert_emails')
    setBusy(false)
    const e = r1.error || r2.error
    if (e) { setMsg({ ok: false, t: errText(e) }); return }
    setSaved({ mode, to: to.trim() }); setMsg({ ok: true, t: 'Saved.' })
  }
  async function test() {
    setBusy(true); setMsg(null)
    const { data, error } = await supabase.functions.invoke('send-invites', { body: { rsvp_alert_test: true } })
    setBusy(false)
    if (error) { setMsg({ ok: false, t: await fnError(error) }); return }
    setMsg(data.sent ? { ok: true, t: 'Sample alert sent. Check your inbox.' } : { ok: false, t: data.skipped ?? 'Nothing was sent.' })
  }
  return (
    <div className="panel">
      <h2>🔔 RSVP alerts for you</h2>
      <p className="small muted" style={{ marginTop: 0 }}>Get an email when someone replies or changes their reply, with their answers, dietary notes and message.</p>
      {msg && <div className={`msg ${msg.ok ? 'ok' : 'bad'}`}>{msg.t}</div>}
      <div className="grid2">
        <div className="field"><span>When</span>
          {[['instant', 'Right away, for every reply'], ['daily', 'One summary each morning (8 am)'], ['off', 'Off']].map(([k, l]) => (
            <label key={k} className="check"><input type="radio" name="alerts" checked={mode === k} onChange={() => setMode(k)} />{l}</label>
          ))}
        </div>
        <label className="field"><span>Send to</span>
          <input className="hin" value={to} onChange={e => setTo(e.target.value)} placeholder="Leave blank to send to the owners" autoComplete="off" />
          <small className="muted">Separate several emails with commas.</small>
        </label>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button className="hbtn primary" style={{ flex: 'none' }} disabled={busy || (mode === saved.mode && to.trim() === saved.to)} onClick={save}>Save</button>
        <button className="hbtn" style={{ flex: 'none' }} disabled={busy} onClick={test}>Send me a sample</button>
      </div>
    </div>
  )
}
