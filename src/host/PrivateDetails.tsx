import { useEffect, useState } from 'react'
import { errText, supabase } from '../lib/supabase'
import { useHost } from './HostApp'

/** Reception address + e-transfer email. Saved privately; guests see them only after they RSVP. */
export default function PrivateDetails() {
  const { can } = useHost()
  const allowed = can('schedule', true) && can('content', true)
  const [addr, setAddr] = useState('')
  const [email, setEmail] = useState('')
  const [saved, setSaved] = useState({ addr: '', email: '' })
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!allowed) return
    Promise.all([
      supabase.from('events').select('address').eq('key', 'dinner').maybeSingle(),
      supabase.from('settings').select('value').eq('key', 'etransfer_email').maybeSingle(),
    ]).then(([e, s]) => {
      const a = e.data?.address ?? '', m = typeof s.data?.value === 'string' ? s.data.value : ''
      setAddr(a); setEmail(m); setSaved({ addr: a, email: m })
    })
  }, [allowed])

  if (!allowed) return null
  const dirty = addr !== saved.addr || email !== saved.email

  async function save() {
    setBusy(true); setMsg(null)
    const { error } = await supabase.rpc('host_set_private_details', { p_reception_address: addr, p_etransfer_email: email })
    setBusy(false)
    if (error) { setMsg({ ok: false, t: errText(error) }); return }
    setSaved({ addr: addr.trim(), email: email.trim() }); setMsg({ ok: true, t: 'Saved. Guests will see these after they RSVP.' })
  }

  return (
    <div className="panel">
      <h2>🔒 Private details</h2>
      <p className="small muted" style={{ marginTop: 0 }}>
        Stored privately and never shown on the public page or in invite emails. A guest only sees them after they RSVP,
        and the address only if they’re invited to dinner or the party.
      </p>
      {msg && <div className={`msg ${msg.ok ? 'ok' : 'bad'}`}>{msg.t}</div>}
      <div className="grid2">
        <label className="field"><span>Angus House address</span>
          <textarea className="hta" style={{ minHeight: 64 }} value={addr} onChange={e => setAddr(e.target.value)} placeholder={'1234 Example Street\nVancouver, BC V6X 1X1'} />
          <small className="muted">{saved.addr ? 'Shown to dinner & party guests who have replied.' : 'Not set: guests see “address coming soon”.'}</small>
        </label>
        <label className="field"><span>E-transfer email for gifts</span>
          <input className="hin" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com" autoComplete="off" />
          <small className="muted">{saved.email ? 'Shown in the Gifts section after guests reply.' : 'Not set: the Gifts section stays hidden.'}</small>
        </label>
      </div>
      <button className="hbtn primary" onClick={save} disabled={busy || !dirty}>{busy ? 'Saving…' : 'Save private details'}</button>
    </div>
  )
}
