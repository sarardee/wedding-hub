import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { Disco, Flower, Glasses, Heart, Rings, Sparkle, Squiggle } from './Doodles'
import { Portal, greetingNames, useGuest } from './useGuest'

/** The digital invitation: doodles draw themselves, the greeting types out, then names, date and the button to the details. */
/** demo = a generic card with no guest data (used to record the email preview GIF). */
export default function InviteCard({ demo }: { demo?: 'A' | 'C' } = {}) {
  const { token: urlToken } = useParams()
  const token = demo ? undefined : urlToken
  const nav = useNavigate()
  const live = useGuest(token)
  const data = demo ? demoPortal(demo) : live.data
  const state = demo ? 'ok' : live.state
  const reduce = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, [])
  const [step, setStep] = useState(0)
  const [typed, setTyped] = useState('')
  const timers = useRef<number[]>([])

  const party = data?.household.group === 'C'
  const hi = demo ? 'you’re invited!' : data ? `dear ${greetingNames(data).toLowerCase()},` : ''

  useEffect(() => {
    if (!demo && token && state === 'ok') supabase.rpc('guest_mark_opened', { p_token: token })
  }, [token, state])

  useEffect(() => {
    if (state !== 'ok') return
    if (reduce) { setTyped(hi); setStep(9); return }
    const at = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms))
    at(150, () => setStep(1))                       // doodles start drawing
    const t0 = 900
    for (let i = 1; i <= hi.length; i++) at(t0 + i * 55, () => setTyped(hi.slice(0, i)))
    const t1 = Math.max(t0 + hi.length * 55 + 350, 4200)   // let the sketch finish first
    at(t1, () => setStep(2))                        // names
    at(t1 + 800, () => setStep(3))                  // getting married
    at(t1 + 1600, () => setStep(4))                 // date
    at(t1 + 2300, () => setStep(5))                 // when / where
    at(t1 + 3000, () => setStep(6))                 // button + confetti
    return () => { timers.current.forEach(clearTimeout); timers.current = [] }
  }, [state, hi, reduce])

  function skip() {
    if (step >= 6) return
    timers.current.forEach(clearTimeout); timers.current = []
    setTyped(hi); setStep(9)
  }

  if (state === 'loading') return <div className="center-msg"><p>Opening your invitation…</p></div>
  if (state !== 'ok' || !data) return <NotFound />

  const on = (n: number) => step >= n

  return (
    <div className={`card-stage ${step >= 6 ? 'done' : ''}`} onClick={skip}>
      {step < 6 && !demo && <button className="skip" onClick={skip}>Skip ›</button>}
      {step >= 6 && !reduce && !demo && <Confetti />}
      <div className="icard" role="main" aria-label={`Invitation to ${data.settings.couple || 'our wedding'}`}>
        <Sparkle on={on(1)} style={{ left: 18, top: 20, width: 40 }} />
        <Sparkle on={on(1)} delay={1.2} style={{ right: 26, top: 64, width: 24 }} />
        {party
          ? <Disco on={on(1)} delay={0.3} style={{ right: 18, top: 16, width: 54 }} />
          : <Rings on={on(1)} delay={0.3} style={{ right: 16, top: 18, width: 70 }} />}
        <Glasses on={on(1)} delay={0.8} style={{ right: 14, bottom: 18, width: 70 }} />
        <Flower on={on(1)} delay={0.5} style={{ left: 14, bottom: 22, width: 52 }} />
        <Heart on={on(3)} delay={0.2} style={{ left: 30, top: '44%', width: 22, stroke: '#ffcae0' }} />

        <figure className={`pola taped ${on(1) ? 'on' : ''}`}>
          <img src={`${import.meta.env.BASE_URL}photos/summit-ring.jpg`} alt="Sara and Michael on a mountaintop, Sara showing her engagement ring" />
          <figcaption>we said yes!</figcaption>
        </figure>
        <p className="hi">{typed}{step < 2 && <span className="caret" />}</p>
        <h1 className={`reveal ${on(2) ? 'on' : ''}`}>{data.settings.couple || 'Sara & Michael'}</h1>
        <p className={`gm reveal ${on(3) ? 'on' : ''}`}>{party ? 'just got married!' : 'are getting married!'}</p>
        <Squiggle on={on(3)} delay={0.3} style={{ position: 'relative', width: 140, marginTop: 6 }} />
        <p className={`dt reveal ${on(4) ? 'on' : ''}`}>04.10.27</p>
        <p className={`when reveal ${on(5) ? 'on' : ''}`}>
          Saturday, April 10, 2027<br />
          {party ? <>8:00 pm until late · Vancouver, BC<br />and now it’s time to party!</> : <>Vancouver, BC</>}
        </p>
        <div className={`card-cta reveal ${on(6) ? 'on' : ''}`}>
          <button className="btn btn-light" onClick={e => { e.stopPropagation(); nav(`/w/${token}`) }} tabIndex={on(6) ? 0 : -1}>
            {data.unlocked ? 'See the details' : 'Open your invitation'}
          </button>
          <small>{data.unlocked ? 'you’ve already replied, thank you!' : 'details & RSVP inside'}</small>
        </div>
      </div>
    </div>
  )
}

function demoPortal(group: 'A' | 'C'): Portal {
  return { household: { display_name: '', group, invited_events: [], rsvp_submitted_at: null, rsvp_message: null }, unlocked: false,
    settings: { couple: 'Sara & Michael' }, guests: [], events: [], timeline: [], content: [], requests: [] }
}

function Confetti() {
  const bits = useMemo(() => Array.from({ length: 46 }, (_, i) => ({
    left: Math.random() * 100, delay: Math.random() * 0.8, dur: 2.4 + Math.random() * 2.2,
    color: ['#ffcae0', '#f4f0a3', '#f8f7e5', '#c49a6c'][i % 4], rot: Math.random() * 360,
  })), [])
  return (
    <div className="confetti" aria-hidden="true">
      {bits.map((b, i) => <i key={i} style={{ left: `${b.left}%`, background: b.color, animationDuration: `${b.dur}s`, animationDelay: `${b.delay}s`, transform: `rotate(${b.rot}deg)` }} />)}
    </div>
  )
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
