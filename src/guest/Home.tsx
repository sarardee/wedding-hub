import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { Flower, Glasses, Rings, Sparkle } from './Doodles'

/** Public landing page: shows only names and date. Everything else needs a personal invite link. */
export default function Home() {
  const [info, setInfo] = useState<Record<string, string>>({})
  const [on, setOn] = useState(false)
  useEffect(() => {
    supabase.rpc('public_info').then(({ data }) => data && setInfo(data))
    const t = setTimeout(() => setOn(true), 100); return () => clearTimeout(t)
  }, [])
  return (
    <div className="center-msg" style={{ position: 'relative', overflow: 'hidden' }}>
      <Sparkle on={on} style={{ left: '8%', top: '10%', width: 46 }} />
      <Rings on={on} delay={0.3} style={{ right: '8%', top: '9%', width: 84 }} />
      <Glasses on={on} delay={0.6} style={{ right: '7%', bottom: '8%', width: 80 }} />
      <Flower on={on} delay={0.4} style={{ left: '7%', bottom: '9%', width: 60 }} />
      <div>
        <h1 style={{ fontSize: 'clamp(60px,16vw,110px)' }}>{info.couple || 'Sara & Michael'}</h1>
        <p style={{ fontSize: 20 }}>04 · 10 · 27 &nbsp;·&nbsp; {info.city || 'Vancouver, BC'}</p>
        <p>Invited? Open the personal link in your invitation email to see the details and RSVP.</p>
        <p className="small" style={{ marginTop: 40 }}><Link to="/host" style={{ color: '#cfd3c2' }}>Hosts</Link></p>
      </div>
    </div>
  )
}
