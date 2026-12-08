import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import ProposalPolaroid from './ProposalPolaroid'
import { sound } from './paperSounds'
import { GuestEvent, Portal, greetingNames, prettyDate, useGuest } from './useGuest'

/*
  The invitation, opened like a real one:
  sealed  → the envelope waits, with a gentle "you've got an invitation…"
  opening → the wax seal lets go and the flap lifts
  out     → a folded card slides up out of the envelope
  center  → the envelope drops away and the folded card floats to the middle
  unfold1 → the card unfolds once (top to bottom)…
  unfold2 → …and again (left to right), flat
  story   → our pencil-drawn proposal plays on the paper, then turns into the real photo
  final   → the card settles and the invitation details appear under the photo
*/
type Stage = 'sealed' | 'opening' | 'out' | 'center' | 'unfold1' | 'unfold2' | 'story' | 'final'
const ORDER: Stage[] = ['sealed', 'opening', 'out', 'center', 'unfold1', 'unfold2', 'story', 'final']

/** demo = a generic invite with no guest data, used to record the email preview (stops once the card is out). */
export default function InviteCard({ demo }: { demo?: 'A' | 'C' } = {}) {
  const { token: urlToken } = useParams()
  const token = demo ? undefined : urlToken
  const nav = useNavigate()
  const live = useGuest(token)
  const data = demo ? demoPortal(demo) : live.data
  const state = demo ? 'ok' : live.state
  const reduce = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, [])
  const [stage, setStage] = useState<Stage>('sealed')
  const [replay, setReplay] = useState(0)
  const [still, setStill] = useState(false)
  const [muted, setMuted] = useState(sound.muted)
  const timers = useRef<number[]>([])
  const at = (n: Stage) => ORDER.indexOf(stage) >= ORDER.indexOf(n)

  useEffect(() => {
    if (!demo && token && state === 'ok') supabase.rpc('guest_mark_opened', { p_token: token })
  }, [token, state])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  useEffect(() => { if (demo) { const t = window.setTimeout(open, 1100); return () => clearTimeout(t) } }, [demo])

  function open() {
    if (stage !== 'sealed') return
    sound.unlock()
    if (reduce) { setStill(true); setStage('final'); return }
    const q = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms))
    setStage('opening'); sound.pop()
    q(250, () => sound.flap())
    q(1000, () => { setStage('out'); sound.slide() })
    if (demo) return
    q(2000, () => setStage('center'))
    q(2950, () => { setStage('unfold1'); sound.unfold() })
    q(3800, () => { setStage('unfold2'); sound.unfold() })
    q(4700, () => setStage('story'))
  }

  function skip() {
    timers.current.forEach(clearTimeout); timers.current = []
    setStill(true); setStage('final')
  }

  if (state === 'loading') return <div className="center-msg"><p>Opening your invitation…</p></div>
  if (state !== 'ok' || !data) return <NotFound />

  const s = data.settings
  const couple = s.couple || 'Sara & Michael'
  const party = data.household.group === 'C'
  const names = demo ? '' : greetingNames(data).toLowerCase()
  const toDetails = () => nav(`/w/${token}`)

  return (
    <main className={`inv st-${stage}`} aria-label={`Invitation to the wedding of ${couple}`}>
      {stage !== 'sealed' && stage !== 'final' && !demo && <button type="button" className="inv-skip" onClick={skip}>Skip ›</button>}
      {!demo && <button type="button" className="inv-sound" onClick={() => { const m = !muted; sound.setMuted(m); setMuted(m); if (!m) sound.unlock() }}
        aria-label={muted ? 'Turn sound on' : 'Turn sound off'} aria-pressed={!muted}>{muted ? <SoundOff /> : <SoundOn />}</button>}

      <div className="inv-center">
        <p className="inv-hi" aria-hidden={at('center')}>{names ? `dear ${names},` : 'for you'}</p>

        {/* the envelope (back, then the folded card, then the front pocket and flap on top) */}
        {!at('unfold2') && <>
          <div className="env-part env-back" aria-hidden="true"><EnvelopeBack /></div>
          <div className="env-part env-front" aria-hidden="true"><EnvelopeFront /></div>
          <div className="env-part env-flap" aria-hidden="true">
            <div className="flap-face"><svg viewBox="0 0 400 170" preserveAspectRatio="none"><path d="M0 0H400L214 162Q200 172 186 162Z" fill="url(#env-paper)" stroke="rgba(90,70,40,.18)" /></svg></div>
            <div className="flap-face flap-in"><svg viewBox="0 0 400 170" preserveAspectRatio="none"><path d="M0 0H400L214 162Q200 172 186 162Z" fill="#16302a" /><path d="M0 0H400L214 162Q200 172 186 162Z" fill="url(#env-dots)" /></svg></div>
          </div>
          <button type="button" className="env-part env-seal" onClick={open} aria-label="Open your invitation" disabled={stage !== 'sealed'}><Seal /></button>
        </>}

        {/* the folded card: four quarters that unfold like real paper */}
        {!at('story') && <div className="sheet" aria-hidden="true">
          <div className="half hl"><div className="q qt" /><div className="q qb" /></div>
          <div className="half hr"><div className="q qt" /><div className="q qb" /></div>
        </div>}

        {/* the open card: the story, then the photo and the invitation */}
        {at('story') && <article className="card-open">
          <div className="card-pic">
            <ProposalPolaroid bare play={stage === 'story' || replay > 0} still={still} replay={replay} onDone={() => setStage('final')} />
            <span className="crease v" /><span className="crease h" />
          </div>
          <div className="card-more"><div>
            <p className="cap">we said yes! <span>· Pump Peak</span></p>
            {names && <p className="dear">dear {names},</p>}
            <p className="lead">{party ? 'we got married! come celebrate with us at' : 'together with our families, we invite you to the wedding of'}</p>
            <h1>{couple}</h1>
            <p className="date">{prettyDate(s.wedding_date) || 'Saturday, April 10, 2027'}</p>
            <EventList events={data.events} city={s.city} unlocked={data.unlocked} party={party} />
            <button type="button" className="btn btn-dark inv-rsvp" onClick={toDetails} tabIndex={stage === 'final' ? 0 : -1}>
              {data.unlocked ? 'See your reply & the details' : 'RSVP & all the details'}
            </button>
            <p className="by">{data.unlocked ? 'you’ve already replied, thank you!' : s.rsvp_deadline ? `please reply by ${prettyDate(s.rsvp_deadline).replace(/^\w+, /, '')}` : 'details & RSVP inside'}</p>
            <button type="button" className="linkbtn again" onClick={() => { setStill(false); setReplay(r => r + 1) }} tabIndex={stage === 'final' ? 0 : -1}>↻ watch our story again</button>
            <p className="love">with love, {couple}</p>
          </div></div>
        </article>}

        <div className="inv-prompt">
          <p>{data.unlocked ? 'your invitation' : 'you’ve got an invitation…'}</p>
          <button type="button" className="btn btn-light" onClick={open} disabled={stage !== 'sealed'}>Open</button>
        </div>
      </div>
    </main>
  )
}

function EventList({ events, city, unlocked, party }: { events: GuestEvent[]; city?: string; unlocked: boolean; party: boolean }) {
  if (!events.length) return <p className="where">{party ? '8:00 pm until late' : ''}{city ? ` · ${city}` : ''}</p>
  const label = (n: string) => { const t = n.replace(/^The /, ''); return t[0].toUpperCase() + t.slice(1) }
  return (
    <ul className="inv-events">
      {events.map(e => (
        <li key={e.key}>
          <b>{label(e.name)}</b><span className="tm">{e.time_label}</span>
          <span className="vn">{e.venue_name}</span>
          <span className="ad">{e.address ? e.address.split('\n')[0] : unlocked ? city : 'address shared after you RSVP'}</span>
        </li>
      ))}
    </ul>
  )
}

// ---------------------------------------------------------------- envelope drawings
function EnvelopeBack() {
  return (
    <svg viewBox="0 0 400 272" preserveAspectRatio="none">
      <defs>
        <linearGradient id="env-paper" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f6efdf" /><stop offset="1" stopColor="#eee4cf" /></linearGradient>
        <pattern id="env-dots" width="14" height="14" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.2" fill="#ffcae0" opacity=".55" /><circle cx="10" cy="10" r="1" fill="#f8f7e5" opacity=".35" /></pattern>
      </defs>
      <rect width="400" height="272" rx="6" fill="#16302a" />
      <rect width="400" height="272" rx="6" fill="url(#env-dots)" />
    </svg>
  )
}

function EnvelopeFront() {
  return (
    <svg viewBox="0 0 400 272" preserveAspectRatio="none">
      <path d="M0 6Q0 0 6 0L196 128Q200 131 204 128L394 0Q400 0 400 6V266Q400 272 394 272H6Q0 272 0 266Z" fill="url(#env-paper)" />
      <path d="M0 272L176 140Q200 124 224 140L400 272" fill="none" stroke="rgba(90,70,40,.16)" strokeWidth="1.4" />
      <path d="M2 4L190 132M398 4L210 132" stroke="rgba(90,70,40,.12)" strokeWidth="1.2" />
    </svg>
  )
}

function Seal() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <path d="M50 4C60 3 63 11 72 11C82 12 84 21 90 28C96 36 93 44 96 52C98 62 90 66 88 75C85 85 75 85 68 91C60 97 52 93 44 96C35 98 30 90 22 87C13 83 13 73 8 66C3 58 7 50 5 42C4 32 12 28 16 20C21 11 31 13 38 8C42 5 46 4 50 4Z" fill="#7a2b3d" />
      <circle cx="50" cy="50" r="31" fill="none" stroke="#5c1d2c" strokeWidth="3" />
      <circle cx="50" cy="50" r="31" fill="none" stroke="#a5576a" strokeWidth="1" opacity=".6" transform="translate(-1 -1)" />
      <text x="50" y="59" textAnchor="middle" fill="#f3d7dd" fontFamily="'Instrument Serif',serif" fontStyle="italic" fontSize="27">S&amp;M</text>
      <path d="M30 22Q40 15 52 16" fill="none" stroke="#c27b8c" strokeWidth="2.5" strokeLinecap="round" opacity=".55" />
    </svg>
  )
}

const SoundOn = () => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9h4l5-4v14l-5-4H4z" /><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" /></svg>
const SoundOff = () => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9h4l5-4v14l-5-4H4z" /><path d="M17 9l5 6M22 9l-5 6" /></svg>

function demoPortal(group: 'A' | 'C'): Portal {
  return { household: { display_name: '', group, invited_events: [], rsvp_submitted_at: null, rsvp_message: null }, unlocked: false,
    settings: { couple: 'Sara & Michael' }, guests: [], events: [], timeline: [], content: [], requests: [] }
}

export function NotFound() {
  return (
    <div className="center-msg">
      <div>
        <h1>Hmm, we can’t find that invite</h1>
        <p>Please use the personal link from your invitation email. If it still doesn’t work, text Sara or Michael and we’ll sort it out.</p>
        <Link className="btn btn-light" to="/">Go to the home page</Link>
      </div>
    </div>
  )
}

