import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import ProposalPolaroid from './ProposalPolaroid'
import { sound } from './paperSounds'
import { GuestEvent, Portal, greetingNames, prettyDate, useGuest } from './useGuest'

/*
  The invitation, opened like a real one, over our little film:
  sealed  → the film waits on its first frame: a gold envelope, our wax seal, "click to open"
  opening → the seal lets go and the film plays: the flap opens and a blank card rises out
  handoff → the film's card becomes real paper (same place, same colour) as the film softens behind it
  center  → the folded paper lifts to the middle of the screen
  unfold1 → it unfolds once (top to bottom)…
  unfold2 → …and again (left to right), flat
  story   → our pencil-drawn proposal plays on the paper, then turns into the real photo
  final   → the card settles and the invitation details appear under the photo
*/
type Stage = 'sealed' | 'opening' | 'handoff' | 'center' | 'unfold1' | 'unfold2' | 'story' | 'final'
const ORDER: Stage[] = ['sealed', 'opening', 'handoff', 'center', 'unfold1', 'unfold2', 'story', 'final']
const BASE = import.meta.env.BASE_URL

/** demo = a generic invite with no guest data, used to record the email preview (stops once the film's card is out). */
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
  const [lift, setLift] = useState<string | undefined>()
  const timers = useRef<number[]>([])
  const film = useRef<HTMLVideoElement>(null)
  const filmCard = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const handedOff = useRef(false)
  const fit = useRef({ dx: 0, dy: 0, sx: 1, sy: 1, checked: true })
  // once the paper is placed over the film's card, check it landed exactly there and nudge it if not (before it is painted)
  useLayoutEffect(() => {
    const f = fit.current
    if (!lift || f.checked) return
    f.checked = true
    const c = filmCard.current?.getBoundingClientRect(), s = sheet.current?.querySelector('.hl .qt')?.getBoundingClientRect()
    if (!c || !s) return
    const ex = c.left + c.width / 2 - (s.left + s.width / 2), ey = c.top + c.height / 2 - (s.top + s.height / 2)
    if (Math.abs(ex) > .5 || Math.abs(ey) > .5) { f.dx += ex; f.dy += ey; setLift(liftTransform(f)) }
  }, [lift])
  const at = (n: Stage) => ORDER.indexOf(stage) >= ORDER.indexOf(n)
  const q = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms))

  useEffect(() => {
    if (!demo && token && state === 'ok') supabase.rpc('guest_mark_opened', { p_token: token })
  }, [token, state])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  useEffect(() => { if (demo) { const t = window.setTimeout(open, 1100); return () => clearTimeout(t) } }, [demo])

  function open() {
    if (stage !== 'sealed') return
    sound.unlock()
    if (reduce) { setStill(true); setStage('final'); return }
    setStage('opening'); sound.pop()
    const v = film.current
    q(140, () => {
      if (!v) return handoff()
      v.play().catch(() => handoff())
    })
    q(330, () => sound.flap())
    q(620, () => sound.slide())
    q(2600, handoff)                       // in case the film never reports that it ended
  }

  // the film's card is replaced by real paper, exactly where it is, then the paper lifts to the middle
  function handoff() {
    if (handedOff.current) return
    handedOff.current = true
    if (demo) return
    const c = filmCard.current?.getBoundingClientRect(), s = sheet.current?.querySelector('.hl .qt')?.getBoundingClientRect()
    if (c && s && c.width && s.width) {
      const quarter = s.width                                             // the folded paper shows one quarter of the sheet
      const qx = s.left + s.width / 2, qy = s.top + s.height / 2          // its centre while it rests in the middle
      const dx = c.left + c.width / 2 - qx, dy = c.top + c.height / 2 - qy
      fit.current = { dx, dy, sx: c.width / quarter, sy: c.height / quarter, checked: false }
      setLift(liftTransform(fit.current))
    }
    setStage('handoff')
    q(450, () => { setLift(undefined); setStage('center') })
    q(1400, () => { setStage('unfold1'); sound.unfold() })
    q(2250, () => { setStage('unfold2'); sound.unfold() })
    q(3150, () => setStage('story'))
  }

  function skip() {
    timers.current.forEach(clearTimeout); timers.current = []
    handedOff.current = true
    setLift(undefined); setStill(true); setStage('final')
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
      {/* our film: a gold envelope over a clip of us; it plays when the seal is opened */}
      <div className="reel-bg" aria-hidden="true" style={{ backgroundImage: `url(${BASE}invite/reel-still.jpg)` }} />
      <div className="reel">
        <img className="reel-still" src={`${BASE}invite/reel-still.jpg`} alt="" aria-hidden="true" />
        <video ref={film} className="reel-film" src={`${BASE}invite/reel.mp4`} poster={`${BASE}invite/reel-poster.jpg`}
          muted playsInline preload="auto" aria-hidden="true" onEnded={handoff} />
        <div className="reel-card" ref={filmCard} aria-hidden="true" />
        <p className="inv-hi" aria-hidden={stage !== 'sealed'}>{names ? `dear ${names},` : 'for you'}</p>
        <button type="button" className="env-seal" onClick={open} aria-label="Open your invitation" disabled={stage !== 'sealed'}><Seal /></button>
        <div className="inv-prompt">
          <p>{data.unlocked ? 'your invitation' : 'you’ve got an invitation…'}</p>
          <button type="button" className="btn btn-light" onClick={open} disabled={stage !== 'sealed'}>Click to open</button>
        </div>
      </div>

      {stage !== 'sealed' && stage !== 'final' && !demo && <button type="button" className="inv-skip" onClick={skip}>Skip ›</button>}
      {!demo && <button type="button" className="inv-sound" onClick={() => { const m = !muted; sound.setMuted(m); setMuted(m); if (!m) sound.unlock() }}
        aria-label={muted ? 'Turn sound on' : 'Turn sound off'} aria-pressed={!muted}>{muted ? <SoundOff /> : <SoundOn />}</button>}

      <div className="inv-center">
        {/* the folded paper: four quarters that unfold like real paper */}
        {!at('story') && <div className="sheet" ref={sheet} aria-hidden="true" style={lift ? { transform: lift, transition: 'none' } : undefined}>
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
            <button type="button" className="linkbtn again" onClick={() => { setStill(false); setReplay(r => r + 1) }} tabIndex={stage === 'final' ? 0 : -1}>↻ watch our story again</button>
            {names && <p className="dear">dear {names},</p>}
            <p className="lead">{party ? 'we got married! come celebrate with us at' : 'together with our families, we invite you to the wedding of'}</p>
            <h1>{couple}</h1>
            <p className="date">{prettyDate(s.wedding_date) || 'Saturday, April 10, 2027'}</p>
            <EventList events={data.events} city={s.city} unlocked={data.unlocked} party={party} />
            <button type="button" className="btn btn-dark inv-rsvp" onClick={toDetails} tabIndex={stage === 'final' ? 0 : -1}>
              {data.unlocked ? 'See your reply & the details' : 'RSVP & all the details'}
            </button>
            <p className="by">{data.unlocked ? 'you’ve already replied, thank you!' : s.rsvp_deadline ? `please reply by ${prettyDate(s.rsvp_deadline).replace(/^\w+, /, '')}` : 'details & RSVP inside'}</p>
            <p className="love">with love, {couple}</p>
          </div></div>
        </article>}
      </div>
    </main>
  )
}

function liftTransform(f: { dx: number; dy: number; sx: number; sy: number }) {
  return `translate(calc(var(--cw) * .25 + ${f.dx.toFixed(1)}px), calc(var(--cw) * .25 + ${f.dy.toFixed(1)}px)) scale(${f.sx.toFixed(4)}, ${f.sy.toFixed(4)})`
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
          {e.address && <span className="ad">{e.address.split('\n')[0]}</span>}
        </li>
      ))}
    </ul>
  )
}

// ---------------------------------------------------------------- envelope drawings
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

