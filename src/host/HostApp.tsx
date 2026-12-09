import { FormEvent, createContext, useContext, useEffect, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { errText, siteUrl, supabase } from '../lib/supabase'
import Overview from './Overview'
import Guests from './Guests'
import Seating from './Seating'
import PhotosAdmin from './PhotosAdmin'
import HostsAdmin from './HostsAdmin'
import RequestsAdmin from './RequestsAdmin'
import PrivateDetails from './PrivateDetails'
import Updates from './Updates'
import { Budget, Content, Decisions, Documents, Questions, Schedule, SettingsPage, Tasks, Vendors } from './Pages'

export type Host = { id: string; email: string; display_name: string | null; role: 'owner' | 'editor' | 'viewer'; sections: string[] | null }
type Ctx = { me: Host; can: (section: string, write?: boolean) => boolean }
const HostCtx = createContext<Ctx>(null!)
export const useHost = () => useContext(HostCtx)

export const SECTIONS: { key: string; path: string; label: string; icon: string }[] = [
  { key: 'overview', path: '', label: 'Overview', icon: '🏠' },
  { key: 'guests', path: 'guests', label: 'Guests & invites', icon: '💌' },
  { key: 'updates', path: 'updates', label: 'Updates & alerts', icon: '📣' },
  { key: 'requests', path: 'requests', label: 'Requests & notes', icon: '🎵' },
  { key: 'seating', path: 'seating', label: 'Seating', icon: '🪑' },
  { key: 'schedule', path: 'schedule', label: 'Schedule', icon: '🕐' },
  { key: 'tasks', path: 'tasks', label: 'To-dos', icon: '✅' },
  { key: 'questions', path: 'questions', label: 'Open questions', icon: '❓' },
  { key: 'vendors', path: 'vendors', label: 'Vendors', icon: '🤝' },
  { key: 'budget', path: 'budget', label: 'Budget', icon: '💵' },
  { key: 'documents', path: 'documents', label: 'Documents', icon: '📄' },
  { key: 'content', path: 'content', label: 'Guest website', icon: '🌿' },
  { key: 'photos', path: 'photos', label: 'Photos', icon: '📷' },
  { key: 'decisions', path: 'decisions', label: 'Decisions log', icon: '📌' },
  { key: 'hosts', path: 'hosts', label: 'Hosts & access', icon: '🔑' },
]

export default function HostApp() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [me, setMe] = useState<Host | null | undefined>(undefined)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) { setMe(session === null ? null : undefined); return }
    supabase.rpc('whoami_host').then(({ data }) => setMe((data as Host) ?? null))
  }, [session])

  if (session === undefined || (session && me === undefined)) return <div className="login"><p style={{ color: '#f8f7e5' }}>Loading…</p></div>
  if (!session) return <Login />
  if (!me) return <NoAccess email={session.user.email} />

  const can = (s: string, write = false) => {
    const section = s === 'updates' ? 'guests' : s
    if (me.role === 'owner') return true
    if (section === 'hosts') return false
    if (section !== 'overview' && me.sections && !me.sections.includes(section)) return false
    return !write || me.role === 'editor'
  }
  return (
    <HostCtx.Provider value={{ me, can }}>
      <Shell />
    </HostCtx.Provider>
  )
}

function Shell() {
  const { me, can } = useHost()
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  useEffect(() => setOpen(false), [loc.pathname])
  const allowed = SECTIONS.filter(s => s.key === 'overview' || can(s.key))
  const page = (key: string, el: JSX.Element) => can(key) ? el : <Navigate to="/host" replace />
  return (
    <div className="host">
      <button className="menu-btn" onClick={() => setOpen(true)}>☰ Menu</button>
      <aside className={`host-side ${open ? 'open' : ''}`}>
        <div className="brand">S & M · planning</div>
        {allowed.map(s => <NavLink key={s.key} to={`/host/${s.path}`} end={s.path === ''}><span>{s.icon}</span>{s.label}</NavLink>)}
        <div className="who">
          Signed in as {me.display_name || me.email} ({me.role})<br />
          <a href={siteUrl('/')} target="_blank" rel="noopener" style={{ padding: '4px 0' }}>View public site ↗</a>
          <button onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </aside>
      <main className="host-main">
        <Routes>
          <Route index element={<Overview />} />
          <Route path="guests" element={page('guests', <Guests />)} />
          <Route path="updates" element={page('updates', <Updates />)} />
          <Route path="requests" element={page('requests', <RequestsAdmin />)} />
          <Route path="seating" element={page('seating', <Seating />)} />
          <Route path="schedule" element={page('schedule', <Schedule />)} />
          <Route path="tasks" element={page('tasks', <Tasks />)} />
          <Route path="questions" element={page('questions', <Questions />)} />
          <Route path="vendors" element={page('vendors', <Vendors />)} />
          <Route path="budget" element={page('budget', <Budget />)} />
          <Route path="documents" element={page('documents', <Documents />)} />
          <Route path="content" element={page('content', <><Content /><div style={{ height: 24 }} /><PrivateDetails /><SettingsPage /></>)} />
          <Route path="photos" element={page('photos', <PhotosAdmin />)} />
          <Route path="decisions" element={page('decisions', <Decisions />)} />
          <Route path="hosts" element={page('hosts', <HostsAdmin />)} />
          <Route path="*" element={<Navigate to="/host" replace />} />
        </Routes>
      </main>
    </div>
  )
}

function Login() {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null)
    if (mode === 'in') {
      const { error } = await supabase.auth.signInWithPassword({ email, password: pw })
      if (error) setMsg({ ok: false, t: error.message.includes('confirm') ? 'Please click the confirmation link we emailed you first.' : errText(error) })
    } else {
      const { data, error } = await supabase.auth.signUp({ email, password: pw, options: { emailRedirectTo: siteUrl('/host') } })
      if (error) setMsg({ ok: false, t: errText(error) })
      else if (!data.session) setMsg({ ok: true, t: 'Check your email and click the confirmation link, then sign in here.' })
    }
    setBusy(false)
  }
  async function reset() {
    if (!email) { setMsg({ ok: false, t: 'Type your email first.' }); return }
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: siteUrl('/host') })
    setMsg(error ? { ok: false, t: errText(error) } : { ok: true, t: 'If that email has an account, a reset link is on its way.' })
  }

  return (
    <div className="login">
      <form onSubmit={submit}>
        <h1>Hosts only</h1>
        <p className="muted small" style={{ marginTop: 0 }}>{mode === 'in' ? 'Sign in to the planning dashboard.' : 'Create your account. Only emails added by Sara or Michael get access.'}</p>
        {msg && <div className={`msg ${msg.ok ? 'ok' : 'bad'}`}>{msg.t}</div>}
        <label className="field"><span>Email</span><input className="hin" type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" /></label>
        <label className="field"><span>Password</span><input className="hin" type="password" value={pw} onChange={e => setPw(e.target.value)} required minLength={8} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></label>
        <button className="hbtn primary" style={{ width: '100%', justifyContent: 'center', padding: 10 }} disabled={busy}>{mode === 'in' ? 'Sign in' : 'Create account'}</button>
        <p className="small" style={{ marginBottom: 0 }}>
          {mode === 'in'
            ? <>First time? <a href="#" onClick={e => { e.preventDefault(); setMode('up') }}>Create your account</a> · <a href="#" onClick={e => { e.preventDefault(); reset() }}>Forgot password</a></>
            : <>Have an account? <a href="#" onClick={e => { e.preventDefault(); setMode('in') }}>Sign in</a></>}
        </p>
      </form>
    </div>
  )
}

function NoAccess({ email }: { email?: string }) {
  return (
    <div className="login">
      <div style={{ background: 'var(--c)', borderRadius: 16, padding: 28, maxWidth: 420 }}>
        <h1 className="amatic" style={{ fontSize: 40, margin: 0, color: 'var(--g)' }}>Not on the host list</h1>
        <p>{email} is signed in, but hasn’t been given access. Ask Sara or Michael to add this email under <b>Hosts & access</b>.</p>
        <button className="hbtn" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
    </div>
  )
}
