import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { errText, supabase } from '../lib/supabase'
import { NotFound } from './InviteCard'
import { GuestEvent, Portal as P, Reply, greetingNames, prettyDate, useGuest } from './useGuest'

const photo = `${import.meta.env.BASE_URL}photos/`

export default function Portal() {
  const { token } = useParams()
  const { data, setData, state } = useGuest(token)
  const [editing, setEditing] = useState(false)

  useEffect(() => { if (token && state === 'ok') supabase.rpc('guest_mark_opened', { p_token: token }) }, [token, state])
  const [updates, setUpdates] = useState<GuestUpdate[]>([])
  const replied = data?.household.rsvp_submitted_at
  useEffect(() => {
    if (token && state === 'ok') supabase.rpc('guest_updates', { p_token: token }).then(({ data }) => setUpdates((data ?? []) as GuestUpdate[]))
  }, [token, state, replied])

  if (state === 'loading') return <div className="center-msg"><p>Loading…</p></div>
  if (state !== 'ok' || !data || !token) return <NotFound />

  const s = data.settings
  const party = data.household.group === 'C'
  // Songs, snacks and games are for the dinner and party, so guests coming only to the ceremony don't get the requests box.
  const reception = data.household.invited_events.some(e => e !== 'ceremony')
  // Places whose address is only shown once they reply.
  const hiddenAddrs = venues(data.events).filter(v => !v.address).map(v => v.venue_name?.replace(/^the /i, '') || '')
  const unlocked = data.unlocked
  const byKind = (k: string) => data.content.filter(c => c.section === k)
  const wear = byKind('dress_code')
  const faqs = data.content.filter(c => ['faq', 'details', 'travel', 'stay', 'other'].includes(c.section))
  const gifts = byKind('gifts')
  const etransfer = data.private?.etransfer_email
  // Gifts are there for anyone who goes looking (menu link, near the bottom), but nothing points them out.
  const showGifts = unlocked && gifts.length > 0
  const showPhotos = unlocked && s.photos_open === true

  return (
    <>
      {updates.length > 0 && <a className="upd-strip" href="#updates"><span aria-hidden="true">📣</span><span><b>{updates.length > 1 ? 'Latest update: ' : 'Update: '}</b>{updates[0].subject}</span><span className="go">Read</span></a>}
      <header className="hero" id="top">
        <p className="hi">dear {greetingNames(data).toLowerCase()},</p>
        <h1>{s.couple || 'Sara & Michael'}</h1>
        <p className="gm">{party ? <>are getting married!<br />come party with us!</> : 'are getting married!'}</p>
        <p className="dt">04.10.27</p>
        <p className="when">{prettyDate(s.wedding_date)}<br />{s.city}</p>
        <div className="cta">
          {unlocked && hasMaybe(data)
            ? <><a className="btn btn-light" href="#rsvp" onClick={() => setEditing(true)}>Update RSVP</a><span className="by">you said maybe, please change it to a yes or no by {prettyDate(s.rsvp_deadline).replace(/^\w+, /, '')}</span></>
            : unlocked
            ? <><a className="btn btn-light" href="#rsvp" onClick={() => setEditing(true)}>Update RSVP</a><span className="by">✓ thanks for replying! you can change it any time</span></>
            : <><a className="btn btn-light" href="#rsvp">Reply to our invitation</a><span className="by">please reply by {prettyDate(s.rsvp_deadline).replace(/^\w+, /, '')}</span></>}
        </div>
        <Countdown iso={data.events[0]?.starts_at} />
      </header>

      <JumpNav couple={s.couple || 'Sara & Michael'} links={[
        ['day', 'The day'], ['where', 'Where'],
        ...(wear.length > 0 ? [['wear', 'What to wear'] as [string, string]] : []),
        ['know', 'Good to know'],
        ...(unlocked && reception ? [['requests', 'Requests'] as [string, string]] : []),
        ...(showGifts ? [['gifts', 'Gifts'] as [string, string]] : []),
        ...(showPhotos ? [['photos', 'Photos'] as [string, string]] : []),
        ['rsvp', 'RSVP'],
      ]} />

      <main>
        {updates.length > 0 && <GuestUpdates list={updates} />}
        <figure className="band">
          <img src={`${photo}walk-bw.jpg`} alt={`${s.couple || 'Sara & Michael'}, laughing and walking hand in hand down a palm-lined street`} width={1600} height={1097} loading="eager" />
          <figcaption>can’t wait to celebrate with you</figcaption>
        </figure>

        <section className="s" id="day"><div className="wrap">
          <h2 className="h">The day</h2>
          <p className="sub">{prettyDate(s.wedding_date)}</p>
          <div className="card">
            <ol className="tl">
              {(unlocked && data.timeline.length ? data.timeline : data.events.map(e => ({ time_label: e.time_label, title: e.name, description: e.description, location: e.venue_name })))
                .map((t, i) => (
                  <li key={i}><div className="t">{t.time_label}</div>
                    <div><h3>{t.title}</h3>{(t.description || t.location) && <p>{t.description || t.location}</p>}</div></li>
                ))}
            </ol>
          </div>
          {!unlocked && <Teaser items={[
            ...(party ? [] : ['the full schedule']),
            ...(hiddenAddrs.length ? [hiddenAddrs.length > 1 || !hiddenAddrs[0] ? 'addresses' : `the ${hiddenAddrs[0]} address`] : []),
            ...(reception ? ['song & food requests'] : []),
          ]} />}
        </div></section>

        <section className="s" id="where"><div className="wrap">
          <h2 className="h">Where</h2>
          <p className="sub">tap a button to open directions on your phone</p>
          {venues(data.events).map(v => <Place key={v.key} e={v} unlocked={unlocked} />)}
        </div></section>

        {wear.length > 0 && <section className="s" id="wear"><div className="wrap">
          <h2 className="h">What to wear</h2>
          {wear.map(w => <div className="card" key={w.id}><p style={{ margin: 0, fontSize: 19, whiteSpace: 'pre-line' }}>{w.body}</p></div>)}
        </div></section>}

        <section className="s" id="know"><div className="wrap">
          <h2 className="h">Good to know</h2>
          <p className="sub">tap a question to see the answer</p>
          {faqs.map(f => <details className="qa" key={f.id}><summary>{f.title}</summary><p>{f.body}</p></details>)}
          <AskBox token={token} data={data} />
        </div></section>

        {unlocked && reception && <Requests token={token} data={data} onData={setData} />}

        {showGifts && <section className="s" id="gifts"><div className="wrap">
          <h2 className="h">Gifts</h2>
          {gifts.map(g => <div className="card" key={g.id}><p style={{ margin: 0, whiteSpace: 'pre-line' }}>{g.body}</p></div>)}
          {etransfer && <div className="card et-card"><CopyBtn text={etransfer} what="e-Transfer email" label="Interac e-Transfer" /></div>}
        </div></section>}

        {showPhotos && <Photos token={token} />}

        <section className="rsvp" id="rsvp"><div className="wrap">
          <h2 className="h">RSVP</h2>
          <p className="sub">please reply by {prettyDate(s.rsvp_deadline)}</p>
          {unlocked && !editing
            ? <Thanks data={data} onEdit={() => setEditing(true)} />
            : <RsvpForm key={data.guests.map(g => g.id).join()} token={token} data={data} onDone={d => { setData(d); setEditing(false); setTimeout(() => document.getElementById('rsvp')?.scrollIntoView(), 50) }}
                onCancel={() => { setEditing(false); setTimeout(() => document.getElementById('rsvp')?.scrollIntoView(), 50) }} />}
          <SplitInvite token={token} data={data} onData={setData} />
        </div></section>
      </main>

      <footer className="ft">
        <div className="polas" aria-hidden="true">
          <figure className="pola"><img src={`${photo}summit.jpg`} alt="" loading="lazy" width={900} height={1200} /><figcaption>we said yes!</figcaption></figure>
        </div>
        <p className="love">with love, {s.couple || 'Sara & Michael'}</p>
        <p>04 · 10 · 27</p>
        <p className="small">{s.contact_note}</p>
      </footer>
    </>
  )
}

function venues(events: GuestEvent[]) {
  // Dinner and party share a venue: show it once.
  const seen = new Map<string, GuestEvent & { label: string }>()
  for (const e of events) {
    const k = e.venue_name || e.key
    const prev = seen.get(k)
    if (prev) prev.label += ` · ${e.name} ${e.time_label ?? ''}`
    else seen.set(k, { ...e, label: `${e.name} · ${e.time_label ?? ''}` })
  }
  return [...seen.values()]
}

function Place({ e, unlocked }: { e: GuestEvent & { label: string }; unlocked: boolean }) {
  // Map links search the street address the hosts typed in, so a business with a similar name can't hijack the pin.
  const addr = e.address?.split('\n').map(l => l.trim()).filter(Boolean).join(', ')
  const q = encodeURIComponent(addr || e.maps_query || e.venue_name || '')
  return (
    <div className="card place">
      <h3>{e.label}</h3>
      <p className="nm">{e.venue_name}</p>
      {e.address
        ? <>
            <p className="ad">{e.address}</p>
            <div className="links">
              <a href={`https://www.google.com/maps/search/?api=1&query=${q}`} target="_blank" rel="noopener">Google Maps</a>
              <a href={addr ? `https://maps.apple.com/?address=${q}` : `https://maps.apple.com/?q=${q}`} target="_blank" rel="noopener">Apple Maps</a>
            </div>
          </>
        : <span className="soon">{unlocked ? 'Address coming soon. We’ll let you know.' : 'Full address shared after you RSVP'}</span>}
    </div>
  )
}

// What replying opens up, for this guest's group.
function Teaser({ items }: { items: string[] }) {
  return (
    <div className="locked">
      <b>Reply to unlock the rest of the website</b>
      <ul className="unlock-list">{items.map(t => <li key={t}>{t}</li>)}</ul>
    </div>
  )
}

function Countdown({ iso }: { iso: string | null | undefined }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const target = iso ? new Date(iso).getTime() : new Date('2027-04-10T13:00:00-07:00').getTime()
  const ms = Math.max(0, target - now)
  const parts: [number, string, number][] = [[Math.floor(ms / 864e5), 'days', 3], [Math.floor(ms / 36e5) % 24, 'hours', 2], [Math.floor(ms / 6e4) % 60, 'minutes', 2], [Math.floor(ms / 1e3) % 60, 'seconds', 2]]
  const label = `${parts[0][0]} days, ${parts[1][0]} hours and ${parts[2][0]} minutes to go`
  return (
    <div className="cd" role="timer" aria-label={label}>
      {parts.map(([n, l, w]) => (
        <div key={l} aria-hidden="true">
          <b>{String(n).padStart(w, '0').split('').map((d, i) => <Digit key={i} d={d} />)}</b>
          <small>{l}</small>
        </div>
      ))}
    </div>
  )
}

/** One digit that rolls: the old number drops out of view as the new one drops in from above. */
function Digit({ d }: { d: string }) {
  const [shown, setShown] = useState<{ cur: string; prev: string | null; n: number }>({ cur: d, prev: null, n: 0 })
  useEffect(() => { setShown(s => (s.cur === d ? s : { cur: d, prev: s.cur, n: s.n + 1 })) }, [d])
  return (
    <span className="dg">
      {shown.prev !== null && <span key={'p' + shown.n} className="out">{shown.prev}</span>}
      <span key={'c' + shown.n} className={shown.n ? 'in' : ''}>{shown.cur}</span>
    </span>
  )
}

type Answers = Record<string, { responses: Record<string, Reply | undefined>; dietary: string; name: string }>
type Mode = 'all' | 'none' | 'custom'
const hasMaybe = (d: P) => d.guests.some(g => Object.values(g.responses).includes('maybe'))
const evName = (n: string) => { const t = n.replace(/^The /, ''); return t[0].toUpperCase() + t.slice(1) }

const CloseX = ({ label, onClick }: { label: string; onClick: () => void }) =>
  <button type="button" className="rv-x" aria-label={label} title="Close" onClick={onClick}>×</button>

/** The e-Transfer email with a copy button beside it; "Copied" shows under it for a moment after a tap. */
function CopyBtn({ text, what, label }: { text: string; what: string; label: string }) {
  const [done, setDone] = useState(false)
  async function copy() {
    try { await navigator.clipboard.writeText(text) }
    catch {   // older browsers, or no clipboard permission
      const t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0'
      document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove()
    }
    setDone(true); setTimeout(() => setDone(false), 2000)
  }
  return (
    <>
      <div className="et-text">
        <b>{label}</b>
        <span className="type et-email">{text}</span>
        <span className="et-done" aria-live="polite">{done ? '✓ Copied' : ''}</span>
      </div>
      <button type="button" className={`copy-btn${done ? ' done' : ''}`} onClick={copy} aria-label={`Copy the ${what}`} title={`Copy ${what}`}>
        {done
          ? <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          : <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="8.5" y="8.5" width="11" height="11" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M15.5 5.5v-.5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>}
      </button>
    </>
  )
}

/** The RSVP: one tap for the usual answers, or per event and per person (yes, maybe or no) when it's mixed. */
function RsvpForm({ token, data, onDone, onCancel }: { token: string; data: P; onDone: (d: P) => void; onCancel?: () => void }) {
  const evs = data.events
  const guests = data.guests
  const solo = guests.length === 1
  const late = !!data.deadline_passed
  const by = prettyDate(data.settings.rsvp_deadline).replace(/^\w+, /, '')
  const [a, setA] = useState<Answers>(() => Object.fromEntries(guests.map(g => [g.id, { responses: { ...g.responses }, dietary: g.dietary ?? '', name: g.name ?? '' }])))
  const [mode, setMode] = useState<Mode | null>(() => {
    const all = guests.flatMap(g => evs.map(e => g.responses[e.key]))
    if (all.some(v => v === undefined)) return all.some(v => v !== undefined) ? 'custom' : null
    return all.every(v => v === true) ? 'all' : all.every(v => v === false) ? 'none' : 'custom'
  })
  const [diet, setDiet] = useState<Record<string, boolean>>({})
  const [msg, setMsg] = useState(data.household.rsvp_message ?? '')
  const [email, setEmail] = useState(data.household.email ?? '')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const fill = (v: Reply) => setA(p => Object.fromEntries(Object.entries(p).map(([id, x]) => [id, { ...x, responses: Object.fromEntries(evs.map(e => [e.key, v])) }])))
  function choose(m: Mode) {
    setMode(m); setErr('')
    if (m === 'all') fill(true)
    else if (m === 'none') fill(false)
  }
  const answer = (id: string, ev: string, v: Reply) => setA(p => ({ ...p, [id]: { ...p[id], responses: { ...p[id].responses, [ev]: v } } }))
  const set = (id: string, patch: Partial<Answers[string]>) => setA(p => ({ ...p, [id]: { ...p[id], ...patch } }))
  const coming = guests.filter(g => evs.some(e => { const v = a[g.id].responses[e.key]; return v === true || v === 'maybe' }))
  const maybes = evs.filter(e => guests.some(g => a[g.id].responses[e.key] === 'maybe'))
  const unnamedPlusOne = guests.find(g => g.is_plus_one && !g.name && coming.includes(g))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!mode) { setErr('Please choose one of the answers above.'); return }
    if (guests.some(g => evs.some(ev => a[g.id].responses[ev.key] === undefined))) { setErr(solo ? 'Please pick yes, maybe or no for each part of the day.' : 'Please pick yes, maybe or no for everyone, for each part of the day.'); return }
    if (late && guests.some(g => a[g.id].responses.dinner === 'maybe')) { setErr('The reply-by date has passed, so please choose yes or no for dinner.'); return }
    if (email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) { setErr('That email address doesn’t look right. Please check it, or leave it blank.'); return }
    setBusy(true); setErr('')
    const payload = {
      guests: guests.map(g => ({ id: g.id, name: a[g.id].name, dietary: a[g.id].dietary, responses: a[g.id].responses })),
      song: '', message: msg, email: email.trim(),
    }
    const { data: d, error } = await supabase.rpc('guest_submit_rsvp', { p_token: token, p_data: payload })
    setBusy(false)
    if (error) { setErr(errText(error)); return }
    onDone(d as P)
  }

  const Choice = ({ m, title, sub }: { m: Mode; title: string; sub?: string }) => (
    <button type="button" className="rv-choice" aria-pressed={mode === m} onClick={() => choose(m)}>
      <span className="rv-dot" aria-hidden="true" /><span><b>{title}</b>{sub && <small>{sub}</small>}</span>
    </button>
  )

  return (
    <form className="f rv" onSubmit={submit} noValidate>
      <div className="rv-choices" role="group" aria-label="Your reply">
        <Choice m="all" title={solo ? 'Yes, I’ll be there!' : 'Yes, we’ll all be there!'} sub={evs.length > 1 ? evs.map(e => evName(e.name).toLowerCase()).join(' · ') : undefined} />
        <Choice m="custom" title={solo ? (evs.length > 1 ? 'Only some of it, or not sure yet' : 'Not sure yet') : 'It’s a mix, or we’re not sure yet'} sub={solo ? 'choose yes, maybe or no for each part' : 'choose for each person'} />
        <Choice m="none" title={solo ? 'Sorry, I can’t make it' : 'Sorry, none of us can make it'} />
      </div>

      {mode === 'custom' && <div className="rv-evs">
        {evs.map(ev => (
          <fieldset className="rv-ev" key={ev.key}>
            <legend><b>{evName(ev.name)}</b><span>{[ev.time_label, ev.venue_name].filter(Boolean).join(' · ')}</span></legend>
            {guests.map(g => {
              const v = a[g.id].responses[ev.key]
              const label = g.name || (g.is_plus_one ? 'Your plus-one' : 'Guest')
              return (
                <div className="rv-row" key={g.id}>
                  {!solo && <span className="rv-n">{label}</span>}
                  <div className="rv-seg" role="group" aria-label={`${solo ? 'You' : label}: ${ev.name}`}>
                    <button type="button" aria-pressed={v === true} onClick={() => answer(g.id, ev.key, true)}>Yes</button>
                    {!(late && ev.key === 'dinner') && <button type="button" className="mb" aria-pressed={v === 'maybe'} onClick={() => answer(g.id, ev.key, 'maybe')}>Maybe</button>}
                    <button type="button" aria-pressed={v === false} onClick={() => answer(g.id, ev.key, false)}>No</button>
                  </div>
                </div>
              )
            })}
          </fieldset>
        ))}
        {maybes.length > 0 && <p className="rv-note">A maybe is totally fine for now. Please change it to a yes or a no by <b>{by}</b>{maybes.some(e => e.key === 'dinner') ? ' so we can confirm dinner numbers' : ''}. We’ll send you a reminder.</p>}
      </div>}

      {unnamedPlusOne && <div className="rv-more">
        <label htmlFor="p1">Your plus-one’s name <small>(optional)</small></label>
        <input id="p1" value={a[unnamedPlusOne.id].name} onChange={e => set(unnamedPlusOne.id, { name: e.target.value })} autoComplete="off" />
      </div>}

      {mode && mode !== 'none' && coming.length > 0 && <div className="rv-more">
        <p className="rv-lab">Any allergies or dietary needs? <small>(optional)</small></p>
        {solo
          ? <input value={a[guests[0].id].dietary} onChange={e => set(guests[0].id, { dietary: e.target.value })} placeholder="e.g. vegetarian, no nuts" aria-label="Allergies or dietary needs" autoComplete="off" />
          : <>
              <div className="chips">{coming.filter(g => !(diet[g.id] || a[g.id].dietary)).map(g => (
                <button type="button" key={g.id} onClick={() => setDiet(d => ({ ...d, [g.id]: true }))}>+ {a[g.id].name || g.name || 'Plus-one'}</button>
              ))}</div>
              {coming.filter(g => diet[g.id] || a[g.id].dietary).map(g => {
                const who = a[g.id].name || g.name || 'your plus-one'
                return (
                  <div className="rv-box" key={g.id}>
                    <span className="rv-who" aria-hidden="true">{a[g.id].name || g.name || 'Plus-one'}</span>
                    <input className="rv-diet" value={a[g.id].dietary} onChange={e => set(g.id, { dietary: e.target.value })}
                      placeholder={`${a[g.id].name || g.name || 'Plus-one'}: e.g. vegetarian, no nuts`} aria-label={`Allergies or dietary needs for ${who}`} autoComplete="off" autoFocus={diet[g.id] && !a[g.id].dietary} />
                    <CloseX label={`Remove allergies or dietary needs for ${who}`} onClick={() => { set(g.id, { dietary: '' }); setDiet(d => ({ ...d, [g.id]: false })) }} />
                  </div>
                )
              })}
            </>}
      </div>}

      {mode && <div className="rv-more">
        <label htmlFor="em">Email for wedding updates <small>(optional)</small></label>
        <input id="em" type="email" inputMode="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" />
        <p className="rv-hint">We’ll only use it to send you news about the day, like parking or time changes.</p>
        <label htmlFor="msg">Leave a message for Michael and Sara <small>(optional)</small></label>
        <textarea id="msg" value={msg} onChange={e => setMsg(e.target.value)} rows={3} />
      </div>}

      {err && <div className="err" role="alert">{err}</div>}
      <button className="btn btn-light send" type="submit" disabled={busy}>{busy ? 'Sending…' : data.unlocked ? 'Update RSVP' : 'Send RSVP'}</button>
      {data.unlocked && onCancel && <p className="rv-cancel"><button type="button" className="linkbtn" onClick={onCancel}>Keep my current reply</button></p>}
      <p className="note">{data.settings.contact_note}</p>
    </form>
  )
}

/** Lets one invite give some of its people their own invite, emailed to them, so they can reply themselves. */
function SplitInvite({ token, data, onData }: { token: string; data: P; onData: (d: P) => void }) {
  const [open, setOpen] = useState(false)
  const [pick, setPick] = useState<Set<string>>(new Set())
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  if (data.guests.length < 2 && !msg) return null
  const names = data.guests.filter(g => pick.has(g.id)).map(g => g.name || 'your plus-one').join(' & ')
  const toggle = (id: string) => setPick(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n })

  async function send(e: FormEvent) {
    e.preventDefault()
    if (!pick.size) { setMsg({ ok: false, t: 'Choose who should get their own invite.' }); return }
    if (pick.size >= data.guests.length) { setMsg({ ok: false, t: 'At least one person needs to stay on your invite.' }); return }
    setBusy(true); setMsg(null)
    const { data: id, error } = await supabase.rpc('guest_split_invite', { p_token: token, p_guest_ids: [...pick], p_email: email })
    if (error) { setBusy(false); setMsg({ ok: false, t: errText(error) }); return }
    const { data: r } = await supabase.functions.invoke('send-invites', { body: { split: { token, household_id: id } } })
    const { data: d } = await supabase.rpc('guest_portal', { p_token: token })
    setBusy(false)
    if (d) onData(d as P)
    setMsg({ ok: true, t: r?.sent ? `✓ ${names} has their own invite now. We sent it to ${email.trim()}.` : `✓ ${names} has their own invite now. We’ll email it to ${email.trim()} shortly.` })
    setPick(new Set()); setEmail(''); setOpen(false)
  }

  return (
    <div className="split">
      {msg?.ok && <p className="ok" role="status"><span>{msg.t}</span><CloseX label="Dismiss" onClick={() => setMsg(null)} /></p>}
      {!open
        ? data.guests.length > 1 && <button type="button" className="linkbtn" onClick={() => { setOpen(true); setMsg(null) }}>Someone here would rather reply on their own? Send them their own invite</button>
        : <form onSubmit={send} className="split-f">
            <p>Who should get their own invite? They’ll get an email with their own link, and they won’t show on yours anymore.</p>
            <div className="chips">{data.guests.map(g => (
              <label key={g.id} className={pick.has(g.id) ? 'on' : ''}><input type="checkbox" checked={pick.has(g.id)} onChange={() => toggle(g.id)} />{g.name || 'Your plus-one'}</label>
            ))}</div>
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder={names ? `${names.split(' & ')[0]}’s email` : 'Their email'} aria-label="Their email" autoComplete="off" required />
            {msg && !msg.ok && <p className="err" role="alert">{msg.t}</p>}
            <div className="row">
              <button className="btn btn-light" disabled={busy}>{busy ? 'Sending…' : 'Send their invite'}</button>
              <button type="button" className="linkbtn" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </form>}
    </div>
  )
}

const STOP = new Set('a an and are as at be by can do does for from have how i if in is it its me my of on or our should so the there to us we what when where which who will with would you your yours i\'m im it\'s is there any get going need bring'.split(' '))
const SYN: Record<string, string> = { parking: 'park', parked: 'park', kids: 'kid', children: 'kid', child: 'kid', wear: 'dress', attire: 'dress', outfit: 'dress', clothes: 'dress', registry: 'gift', gifts: 'gift', present: 'gift', presents: 'gift', hotel: 'stay', hotels: 'stay', accommodation: 'stay', sleep: 'stay', time: 'when', start: 'when', starts: 'when', begin: 'when', address: 'where', location: 'where', venue: 'where', food: 'eat', dinner: 'eat', menu: 'eat', allergy: 'diet', allergies: 'diet', dietary: 'diet', vegetarian: 'diet', vegan: 'diet', drinks: 'drink', alcohol: 'drink', bar: 'drink', plus: 'guest', guests: 'guest', date: 'guest', photos: 'photo', pictures: 'photo', camera: 'photo', phones: 'phone', bus: 'transit', skytrain: 'transit', taxi: 'transit', uber: 'transit', ride: 'transit', shuttle: 'transit' }
const words = (t: string) => t.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w)).map(w => SYN[w] ?? w.replace(/s$/, ''))

/** "Have another question?" Shows answers we already have, with the option to still send the question to us. */
function AskBox({ token, data }: { token: string; data: P }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<{ title: string; body: string }[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const corpus = useMemo(() => [
    ...data.content.map(c => ({ title: c.title, body: c.body ?? '' })),
    ...data.events.map(e => ({ title: `${e.name}: when and where`, body: [e.time_label, e.venue_name, e.address, e.description].filter(Boolean).join(' · ') })),
  ].filter(c => c.body), [data])

  function look(e: FormEvent) {
    e.preventDefault()
    const qw = new Set(words(q))
    if (!qw.size) return
    const scored = corpus.map(c => {
      const t = words(c.title), b = words(c.body)
      return { c, score: t.filter(w => qw.has(w)).length * 2 + new Set(b.filter(w => qw.has(w))).size }
    }).filter(x => x.score >= 2).sort((x, y) => y.score - x.score).slice(0, 2).map(x => x.c)
    setMsg(null)
    if (scored.length) setHits(scored); else send()
  }
  async function send() {
    setBusy(true)
    const { error } = await supabase.rpc('guest_add_request', { p_token: token, p_kind: 'question', p_body: q })
    setBusy(false)
    if (error) { setMsg({ ok: false, t: errText(error) }); return }
    setQ(''); setHits(null); setMsg({ ok: true, t: 'Sent! We’ll get back to you soon.' })
  }

  return (
    <div className="ask">
      <form onSubmit={look}>
        <label htmlFor="ask-q">Have another question?</label>
        <div className="ask-row">
          <input id="ask-q" value={q} onChange={e => { setQ(e.target.value); setHits(null) }} placeholder="Ask us anything" autoComplete="off" maxLength={1000} />
          <button className="btn btn-dark" disabled={busy || !q.trim()}>{busy ? 'Sending…' : 'Ask'}</button>
        </div>
      </form>
      {hits && <div className="ask-hits" role="status">
        <p className="small muted">This might answer it:</p>
        {hits.map((h, i) => <div key={i} className="ask-hit"><b>{h.title}</b><p>{h.body}</p></div>)}
        <div className="row">
          <button type="button" className="btn btn-dark" onClick={() => { setQ(''); setHits(null); setMsg({ ok: true, t: 'Great, glad that helped!' }) }}>That answers it, thanks</button>
          <button type="button" className="linkbtn" onClick={send} disabled={busy}>Still unclear? Send it to Sara & Michael</button>
        </div>
      </div>}
      {msg && <p className={msg.ok ? 'muted' : 'err'} role="status">{msg.t}</p>}
    </div>
  )
}

function Thanks({ data, onEdit }: { data: P; onEdit: () => void }) {
  const solo = data.guests.length === 1
  const vals = data.guests.flatMap(g => Object.values(g.responses))
  const yes = vals.includes(true), maybe = vals.includes('maybe')
  const by = prettyDate(data.settings.rsvp_deadline).replace(/^\w+, /, '')
  const sent = data.household.rsvp_submitted_at && new Date(data.household.rsvp_submitted_at).toLocaleDateString('en-CA', { month: 'long', day: 'numeric' })
  const who = (g: P['guests'][number]) => g.name || (g.is_plus_one ? 'Plus-one' : 'Guest')
  const maybeEvs = data.events.filter(e => data.guests.some(g => g.responses[e.key] === 'maybe')).map(e => evName(e.name).toLowerCase())
  const going = data.events.filter(e => data.guests.some(g => g.responses[e.key] === true || g.responses[e.key] === 'maybe'))
  const diets = data.guests.filter(g => g.dietary)
  return (
    <div className="done" role="status">
      <p className="done-badge"><span aria-hidden="true">✓</span> Reply received{sent ? ` · ${sent}` : ''}</p>
      <p className="big">{yes ? 'See you there!' : maybe ? 'Hope you can make it!' : 'We’ll miss you!'}</p>
      <p className="done-lead">{yes || maybe
        ? 'Thank you! Addresses and the full schedule are now open to you on this page.'
        : 'Thank you for letting us know. We’ll be thinking of you.'}</p>

      <div className="reply-card">
        <div className="rc-top">
          <h3>{solo ? 'Your reply' : 'Your replies'}</h3>
          <button type="button" className="rc-edit" onClick={onEdit}>Update RSVP</button>
        </div>
        <ul className={`rc-evs${solo ? ' solo' : ''}`}>
          {data.events.map(e => (
            <li key={e.key}>
              <div className="rc-ev"><b>{evName(e.name)}</b><small>{[e.time_label?.replace(/ until late$/, ''), e.venue_name].filter(Boolean).join(' · ')}</small></div>
              <ul className="rc-who">
                {data.guests.map(g => {
                  const v = g.responses[e.key]
                  const k = v === true ? 'yes' : v === 'maybe' ? 'maybe' : 'no'
                  const label = k === 'yes' ? 'Going' : k === 'maybe' ? 'Maybe' : 'Not going'
                  return <li key={g.id} className={`rc-pill ${k}`}><span aria-hidden="true">{k === 'yes' ? '✓' : k === 'maybe' ? '?' : '✕'}</span>{solo ? label : <>{who(g)}<span className="sr"> – {label}</span></>}</li>
                })}
              </ul>
            </li>
          ))}
        </ul>
        {diets.length > 0 && <p className="rc-diet"><b>Dietary notes:</b> {diets.map(g => solo ? g.dietary : `${who(g)}: ${g.dietary}`).join(' · ')}</p>}
        {data.household.email
          ? <p className="rc-mail">Updates will go to <b>{data.household.email}</b></p>
          : <p className="rc-mail">Want wedding updates by email? <button type="button" className="rc-link" onClick={onEdit}>Add your email</button></p>}
        {!solo && <p className="rc-key"><span className="rc-pill yes"><span aria-hidden="true">✓</span>going</span><span className="rc-pill maybe"><span aria-hidden="true">?</span>maybe</span><span className="rc-pill no"><span aria-hidden="true">✕</span>not going</span></p>}
      </div>

      {maybe && <div className="rv-note done-maybe">
        <p>Still deciding on the {maybeEvs.join(' and ')}? Please change it to a yes or a no by <b>{by}</b>. We’ll send you a reminder.</p>
        <button type="button" className="btn btn-light" onClick={onEdit}>Update RSVP</button>
      </div>}

      {going.length > 0 && <div className="done-next">
        <a href="#day">See the schedule</a>
        <a href="#where">Get directions</a>
        <button type="button" onClick={() => downloadIcs(data, going)}>Add to calendar</button>
      </div>}
    </div>
  )
}

/** A calendar file with the events this household said yes or maybe to. Each ends when the next begins; the last runs four hours. */
function downloadIcs(data: P, evs: GuestEvent[]) {
  const all = data.events.filter(e => e.starts_at).sort((x, y) => +new Date(x.starts_at!) - +new Date(y.starts_at!))
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const esc = (t: string) => t.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1')
  const couple = data.settings.couple || 'Sara & Michael'
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//michaelandsara.life//wedding//EN', 'CALSCALE:GREGORIAN']
  for (const e of evs) {
    if (!e.starts_at) continue
    const start = new Date(e.starts_at)
    const next = all[all.findIndex(x => x.key === e.key) + 1]
    const end = next?.starts_at ? new Date(next.starts_at) : new Date(+start + 4 * 3600e3)
    const where = [e.venue_name, e.address?.replace(/\n/g, ', ')].filter(Boolean).join(', ')
    lines.push('BEGIN:VEVENT', `UID:${e.key}-20270410@michaelandsara.life`, `DTSTAMP:${fmt(new Date())}`, `DTSTART:${fmt(start)}`, `DTEND:${fmt(end)}`,
      `SUMMARY:${esc(`${couple}: ${evName(e.name).toLowerCase()}`)}`, ...(where ? [`LOCATION:${esc(where)}`] : []),
      `DESCRIPTION:${esc([e.description, location.href.split('#')[0]].filter(Boolean).join('\n\n'))}`, 'END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: 'sara-and-michael-wedding.ics' })
  document.body.appendChild(link); link.click(); link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

const KINDS: [string, string][] = [['song', 'A song request'], ['food', 'A food or drink idea'], ['entertainment', 'An activity or entertainment idea'], ['other', 'Something else']]

function Requests({ token, data, onData }: { token: string; data: P; onData: (d: P) => void }) {
  const [kind, setKind] = useState('song')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const list = useMemo(() => data.requests, [data.requests])

  async function send(e: FormEvent) {
    e.preventDefault()
    if (!body.trim()) return
    setBusy(true)
    const { data: d, error } = await supabase.rpc('guest_add_request', { p_token: token, p_kind: kind, p_body: body })
    setBusy(false)
    if (error) { setMsg({ ok: false, t: errText(error) }); return }
    setBody(''); setMsg({ ok: true, t: 'Got it, thank you!' }); onData(d as P)
  }

  return (
    <section className="s" id="requests"><div className="wrap">
      <h2 className="h">Requests</h2>
      <p className="sub">songs, snacks, games… tell us what would make the day</p>
      <div className="card">
        <form className="req-form" onSubmit={send}>
          <select value={kind} onChange={e => setKind(e.target.value)} aria-label="Type of request">
            {KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <textarea value={body} onChange={e => setBody(e.target.value)} placeholder={kind === 'song' ? 'Song and artist' : 'Your idea'} rows={3} aria-label="Your request" />
          <button className="btn btn-dark" disabled={busy || !body.trim()}>{busy ? 'Sending…' : 'Send request'}</button>
          {msg && <p className={msg.ok ? 'muted' : 'err'} style={{ margin: 0 }}>{msg.t}</p>}
        </form>
        {list.some(r => r.kind !== 'question') && <ul className="req-list">
          {list.filter(r => r.kind !== 'question').map((r, i) => <li key={i}><span className="tag">{r.kind}</span>{r.body}</li>)}
        </ul>}
      </div>
    </div></section>
  )
}

function Photos({ token }: { token: string }) {
  const [photos, setPhotos] = useState<{ id: string; url: string; caption: string | null }[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  async function load() {
    const { data, error } = await supabase.functions.invoke('guest-photos', { body: { token, action: 'list' } })
    if (error) { setMsg('Photos aren’t available right now.'); setPhotos([]); return }
    setPhotos(data.photos)
  }
  useEffect(() => { load() }, [])

  async function upload(files: FileList | null) {
    if (!files?.length) return
    setBusy(true); setMsg('')
    let n = 0
    for (const f of Array.from(files).slice(0, 20)) {
      if (!f.type.startsWith('image/') || f.size > 25e6) continue
      const { data, error } = await supabase.functions.invoke('guest-photos', { body: { token, action: 'upload', filename: f.name, type: f.type } })
      if (error || !data?.token) continue
      const up = await supabase.storage.from('photos').uploadToSignedUrl(data.path, data.token, f, { contentType: f.type })
      if (!up.error) n++
    }
    setBusy(false); setMsg(n ? `Uploaded ${n} photo${n > 1 ? 's' : ''}. Thank you!` : 'Those didn’t upload. Please try photos under 25 MB.')
    load()
  }

  return (
    <section className="s" id="photos"><div className="wrap">
      <h2 className="h">Photos</h2>
      <p className="sub">our favourite moments, and yours</p>
      <div className="card">
        <label className="btn btn-dark" style={{ width: '100%' }}>
          {busy ? 'Uploading…' : 'Add your photos'}
          <input type="file" accept="image/*" multiple hidden disabled={busy} onChange={e => upload(e.target.files)} />
        </label>
        {msg && <p className="muted small">{msg}</p>}
      </div>
      {photos === null ? <p className="muted">Loading photos…</p>
        : photos.length === 0 ? <p className="muted">No photos yet. Check back soon!</p>
        : <div className="photos-grid">{photos.map(p => <a key={p.id} href={p.url} target="_blank" rel="noopener"><img src={p.url} alt={p.caption || 'Wedding photo'} loading="lazy" /></a>)}</div>}
    </div></section>
  )
}

/* Section links: a row of pills on wider screens, a "Menu" dropdown on phones. */
function JumpNav({ couple, links }: { couple: string; links: [string, string][] }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', out)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <nav className={`jump${open ? ' open' : ''}`} aria-label="Sections" ref={ref}>
      <div className="wrap jump-pills">
        {links.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
      </div>
      <div className="wrap jump-bar">
        <a className="jump-brand" href="#top" onClick={() => setOpen(false)}>{couple}</a>
        <a className="jump-rsvp" href="#rsvp" onClick={() => setOpen(false)}>RSVP</a>
        <button type="button" className="jump-menu" aria-expanded={open} aria-controls="jump-list" onClick={() => setOpen(o => !o)}>
          <span className="jump-ico" aria-hidden="true"><i /><i /><i /></span>Menu
        </button>
      </div>
      <ul id="jump-list" className="jump-list" hidden={!open}>
        {links.map(([id, label]) => <li key={id}><a href={`#${id}`} onClick={() => setOpen(false)}>{label}</a></li>)}
      </ul>
    </nav>
  )
}

type GuestUpdate = { id: string; subject: string; body: string; created_at: string }

/** Updates the couple posted for this guest, newest first; older ones fold away. */
function GuestUpdates({ list }: { list: GuestUpdate[] }) {
  const [all, setAll] = useState(false)
  const day = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { month: 'long', day: 'numeric' })
  const shown = all ? list : list.slice(0, 1)
  return (
    <section className="s upd" id="updates" aria-label="Updates from Sara and Michael"><div className="wrap">
      {shown.map((u, i) => (
        <article key={u.id} className="upd-card">
          <p className="upd-k">{i === 0 ? (list.length > 1 ? 'Latest update' : 'Update') : 'Earlier update'} · {day(u.created_at)}</p>
          <h2>{u.subject}</h2>
          {u.body.split(/\n{2,}/).map((p, j) => <p key={j} className="upd-p">{p}</p>)}
        </article>
      ))}
      {list.length > 1 && <button type="button" className="linkbtn upd-more" onClick={() => setAll(a => !a)}>{all ? 'Show only the latest' : `See ${list.length - 1} earlier update${list.length > 2 ? 's' : ''}`}</button>}
    </div></section>
  )
}
