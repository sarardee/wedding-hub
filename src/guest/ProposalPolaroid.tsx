import { CSSProperties, ReactNode, useEffect, useRef, useState } from 'react'
import { SELFIE } from './selfieLines'

const feFuncR = 'feFuncR', feFuncG = 'feFuncG', feFuncB = 'feFuncB'

/*
  A little pencil-drawn memory inside a Polaroid: we walk up the trail, Michael kneels with the ring,
  Sara says yes, the ring goes on, we take a selfie, and the frozen selfie sketch turns into the real photo.
  The story plays at 8 frames a second on purpose (a hand-drawn, stop-motion feel). Only the final
  sketch-to-photo change is smooth. Everything is drawn in one 620 x 620 SVG, the same size as the photo,
  so the last sketch lines sit exactly on top of the photograph.
*/

const FPS = 8
const S = 620
const INK = '#33322e'
const SOFT = '#8d8a80'
const PAPER = '#f7f3e8'
const photoSrc = `${import.meta.env.BASE_URL}photos/summit-ring.jpg`

// Scene times in seconds.
const T = {
  walk: 0.9, walkEnd: 5.2, zoom: 5.2, zoomEnd: 6.1, turn: 6.3, kneel: 7.0, kneelEnd: 7.7, box: 7.8,
  react: 8.5, nod: 9.3, nodEnd: 10.3, ring: 10.5, ringOn: 11.5, ringDone: 12.2, ringEnd: 12.9,
  stand: 12.9, standEnd: 13.5, phone: 13.6, phoneUp: 14.2, pov: 14.6, povEnd: 15.2, flash: 15.8,
  reveal: 16.3, revealEnd: 19.3, end: 19.6,
}

// ---------------------------------------------------------------- tiny maths helpers
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const ease = (v: number) => { v = clamp(v); return v < .5 ? 2 * v * v : 1 - (-2 * v + 2) ** 2 / 2 }
const prog = (t: number, a: number, b: number) => ease((t - a) / (b - a))
const lerp = (a: number, b: number, k: number) => a + (b - a) * k
const rad = (d: number) => d * Math.PI / 180
type Pt = [number, number]

// The ground: a trail climbing from the bottom left to a flat summit, then a cliff edge.
function groundY(x: number) {
  if (x < 330) return 590 - (x / 330) * 170
  return 420
}

// ---------------------------------------------------------------- the people (side view rig)
type Arm = { a: number; e: number } | { to: Pt }
type Pose = {
  x: number; face: 1 | -1; lean: number; head: number; lift?: number
  legF: [number, number]; legB: [number, number]   // [thigh angle, knee bend]; 0 = straight down, + = forward
  armF: Arm; armB: Arm
  mouth?: 'smile' | 'open' | 'grin'; eyes?: 'dot' | 'happy'
}
type Who = { scale: number; jacket: string; tex: string; hair: 'short' | 'long' }
const MICHAEL: Who = { scale: 1, jacket: '#dfe3e7', tex: 'url(#pp-h1)', hair: 'short' }
const SARA: Who = { scale: .9, jacket: '#cfcdcb', tex: 'url(#pp-h2)', hair: 'long' }
const PANTS = '#9b9892'
const L = { thigh: 34, shin: 34, torso: 48, neck: 5, head: 13, upper: 25, fore: 23 }

const dir = (ang: number, len: number): Pt => [Math.sin(rad(ang)) * len, Math.cos(rad(ang)) * len]   // 0° = down
const add = (p: Pt, q: Pt): Pt => [p[0] + q[0], p[1] + q[1]]

/** Works out the whole figure in local coordinates (facing right, hip at 0,0). */
function solve(p: Pose, w: Who) {
  const k = w.scale
  const hip: Pt = [0, 0]
  const neck = add(hip, dir(180 - p.lean, L.torso * k))
  const shoulder = add(neck, dir(-p.lean, 5 * k))
  const headC = add(neck, dir(180 - p.lean - p.head, (L.neck + L.head) * k))
  const leg = ([a, b]: [number, number]) => { const knee = add(hip, dir(a, L.thigh * k)); return [knee, add(knee, dir(a - b, L.shin * k))] as [Pt, Pt] }
  const arm = (m: Arm, hx: number, hy: number): [Pt, Pt] => {
    if ('a' in m) { const el = add(shoulder, dir(m.a, L.upper * k)); return [el, add(el, dir(m.a + m.e, L.fore * k))] }
    // two-bone reach towards a point (given in local coordinates)
    const tx = (m.to[0] - hx) * p.face, ty = m.to[1] - hy
    const dx = tx - shoulder[0], dy = ty - shoulder[1]
    const l1 = L.upper * k, l2 = L.fore * k
    const d = clamp(Math.hypot(dx, dy), 4, l1 + l2 - .01)
    const base = Math.atan2(dx, dy)
    const bend = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1))
    const a1 = base + bend   // elbow drops below and behind the line to the hand
    const el: Pt = [shoulder[0] + Math.sin(a1) * l1, shoulder[1] + Math.cos(a1) * l1]
    const ux = dx / Math.hypot(dx, dy), uy = dy / Math.hypot(dx, dy)
    return [el, [shoulder[0] + ux * d, shoulder[1] + uy * d]]
  }
  return { hip, neck, shoulder, headC, leg, arm }
}

/** Places a pose on the ground: the lowest foot or knee rests on the trail. */
function place(p: Pose, w: Who) {
  const s = solve(p, w)
  const [kf, ff] = s.leg(p.legF), [kb, fb] = s.leg(p.legB)
  const low = Math.max(ff[1], fb[1], kf[1], kb[1]) + 3
  return { hx: p.x, hy: groundY(p.x) - low - (p.lift ?? 0), s }
}

const P = (pts: Pt[]) => 'M' + pts.map(q => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join('L')

function Person({ p, w, extra }: { p: Pose; w: Who; extra?: (hand: Pt) => ReactNode }) {
  const { hx, hy, s } = place(p, w)
  const k = w.scale
  const legF = s.leg(p.legF), legB = s.leg(p.legB)
  const armF = s.arm(p.armF, hx, hy), armB = s.arm(p.armB, hx, hy)
  const limb = (pts: Pt[], width: number, fill: string, key: string, tex = 'url(#pp-h3)') => <g key={key}>
    <path d={P(pts)} stroke={INK} strokeWidth={width + 2.6} />
    <path d={P(pts)} stroke={fill} strokeWidth={width} />
    <path d={P(pts)} stroke={tex} strokeWidth={width} />
  </g>
  const shoe = (knee: Pt, foot: Pt, key: string) => {
    const a = Math.atan2(foot[0] - knee[0], foot[1] - knee[1])
    const toe: Pt = [foot[0] + Math.cos(a) * 9 * k, foot[1] - Math.sin(a) * 9 * k]
    return <path key={key} d={P([[foot[0] - 2, foot[1]], toe])} stroke={INK} strokeWidth={w.hair === 'long' ? 7 : 8} />
  }
  const hand = (pt: Pt, key: string) => <circle key={key} cx={pt[0]} cy={pt[1]} r={3.6 * k} fill={PAPER} stroke={INK} strokeWidth={1.6} />
  const H = s.headC
  const r = L.head * k
  const tilt = -p.lean - p.head
  const hair = w.hair === 'short'
    ? 'M10 -8C7 -16 -6 -17 -12 -9C-15 -3 -13 4 -11 7C-9 1 -6 -5 1 -7C5 -8 8 -6 10 -8Z'
    : 'M9 -9C4 -17 -9 -17 -14 -8C-18 2 -16 22 -20 41C-14 43 -9 41 -5 36C-8 22 -6 8 -3 -1C1 -6 5 -7 9 -9Z'
  const facePath = (<g transform={`translate(${H[0]} ${H[1]}) rotate(${tilt}) scale(${k})`}>
    <circle r={13} fill={PAPER} stroke={INK} strokeWidth={1.8} />
    <path d="M12.6 -2L15.4 2.6L12.4 3.6" fill="none" stroke={INK} strokeWidth={1.4} />
    {p.eyes === 'happy' ? <path d="M3.5 -2.5Q6 -5.2 8.5 -2.5" fill="none" stroke={INK} strokeWidth={1.5} /> : <circle cx={6.4} cy={-2.6} r={1.4} fill={INK} />}
    {p.mouth === 'open' ? <ellipse cx={8.6} cy={6.6} rx={2.3} ry={3} fill={INK} />
      : p.mouth === 'grin' ? <path d="M4.6 5Q8.4 10.5 12 5.2Z" fill={PAPER} stroke={INK} strokeWidth={1.4} />
      : <path d="M5 5.4Q8.2 8.6 11.2 5.4" fill="none" stroke={INK} strokeWidth={1.4} />}
    <path d={hair} fill={w.hair === 'short' ? '#6b6560' : '#8a7566'} stroke={INK} strokeWidth={1.2} />
    <path d={hair} fill="url(#pp-h3)" />
  </g>)
  return (
    <g transform={`translate(${hx} ${hy}) scale(${p.face} 1)`} fill="none" strokeLinecap="round" strokeLinejoin="round">
      {/* far side */}
      {limb([s.hip, ...legB], 8 * k, PANTS, 'lb')}{shoe(legB[0], legB[1], 'sb')}
      {limb([s.shoulder, ...armB], 7.5 * k, w.jacket, 'ab', w.tex)}{hand(armB[1], 'hb')}
      {/* body */}
      {limb([s.hip, s.neck], 20 * k, w.jacket, 'torso', w.tex)}
      {/* near side */}
      {limb([s.hip, ...legF], 8.5 * k, PANTS, 'lf')}{shoe(legF[0], legF[1], 'sf')}
      {facePath}
      {limb([s.shoulder, ...armF], 8 * k, w.jacket, 'af', w.tex)}{hand(armF[1], 'hf')}
      {extra?.(armF[1])}
    </g>
  )
}

// ---------------------------------------------------------------- poses over time
const STAND = (x: number, face: 1 | -1): Pose => ({ x, face, lean: 2, head: 0, legF: [4, 2], legB: [-4, 2], armF: { a: 8, e: 10 }, armB: { a: -6, e: 8 } })

function walkPose(x: number, phase: number, face: 1 | -1 = 1): Pose {
  const sn = Math.sin(phase), cs = Math.cos(phase)
  return {
    x, face, lean: 9, head: -4,
    legF: [24 * sn, 8 + 26 * Math.max(0, cs)], legB: [-24 * sn, 8 + 26 * Math.max(0, -cs)],
    armF: { a: -20 * sn, e: 18 }, armB: { a: 20 * sn, e: 18 }, lift: Math.abs(cs) * 1.5,
  }
}

function mix(a: Pose, b: Pose, k: number): Pose {
  const arm = (x: Arm, y: Arm): Arm => ('a' in x && 'a' in y) ? { a: lerp(x.a, y.a, k), e: lerp(x.e, y.e, k) } : (k < .5 ? x : y)
  return {
    ...(k < .5 ? a : b), x: lerp(a.x, b.x, k), lean: lerp(a.lean, b.lean, k), head: lerp(a.head, b.head, k),
    legF: [lerp(a.legF[0], b.legF[0], k), lerp(a.legF[1], b.legF[1], k)], legB: [lerp(a.legB[0], b.legB[0], k), lerp(a.legB[1], b.legB[1], k)],
    armF: arm(a.armF, b.armF), armB: arm(a.armB, b.armB), lift: lerp(a.lift ?? 0, b.lift ?? 0, k),
  }
}

/** Where each of us is (and what we're doing) at time t. Michael kneels on his left knee, facing Sara. */
function poses(t: number): { m: Pose; s: Pose; box: number; heart: number; phone: number } {
  const SX = 392, MX = 452   // where we stop on the summit
  if (t < T.walkEnd) {
    const k = clamp((t - T.walk) / (T.walkEnd - T.walk))
    const mx = lerp(48, 436, k), ph = (t - T.walk) * Math.PI * 3.1
    const moving = k > 0 && k < 1
    const m = moving ? walkPose(mx, ph) : STAND(mx, 1)
    const s = moving ? walkPose(mx - 44, ph + .5) : STAND(mx - 44, 1)
    // holding hands while we walk: Sara's front hand reaches Michael's back hand
    const mp = place(m, MICHAEL), mh = mp.s.arm(m.armB, mp.hx, mp.hy)[1]
    s.armF = { to: [mp.hx + mh[0], mp.hy + mh[1]] }
    return { m, s, box: 0, heart: 0, phone: 0 }
  }
  const s0 = STAND(SX, 1)
  // Michael turns around to face Sara, steps back, kneels and opens the box.
  const mStand: Pose = STAND(436, 1)
  const mFace: Pose = { ...STAND(MX, -1), armF: { a: 12, e: 30 }, armB: { a: -4, e: 20 } }
  const mKneel: Pose = { x: MX, face: -1, lean: 4, head: -4, legF: [84, 88], legB: [2, 94], armF: { a: 60, e: 30 }, armB: { a: 20, e: 60 } }
  let m: Pose
  if (t < T.turn) m = mStand
  else if (t < T.kneel) m = mix({ ...mStand, face: -1 }, mFace, prog(t, T.turn, T.kneel - .2))
  else if (t < T.stand) {
    m = mix(mFace, mKneel, prog(t, T.kneel, T.kneelEnd))
    if (t >= T.box) {
      const p = place(m, MICHAEL)
      const reach = prog(t, T.box, T.box + .5)
      m.armF = { to: [p.hx - lerp(12, 36, reach), p.hy - lerp(14, 40, reach)] }
      m.head = -14
    }
  } else {
    // stands up, steps closer, and leans in for the selfie
    const k = prog(t, T.stand, T.standEnd)
    m = mix(mKneel, { ...STAND(lerp(MX, 424, k), -1), lean: 8, head: 10 }, k)
  }
  // Sara: surprised, hands to her face, a little hop, then nods yes.
  let s: Pose = { ...s0, mouth: 'smile' }
  if (t >= T.react) {
    s = { ...s0, mouth: 'open', eyes: 'dot', lift: t > T.react + .25 && t < T.react + .5 ? 7 : 0 }
    const sp = place(s, SARA), hx = sp.hx + sp.s.headC[0], hy = sp.hy + sp.s.headC[1]
    s.armF = { to: [hx + 8, hy + 10] }; s.armB = { to: [hx + 3, hy + 12] }
    if (t >= T.nod) {
      const n = clamp((t - T.nod) / (T.nodEnd - T.nod))
      s.head = Math.max(0, Math.sin(n * Math.PI * 6)) * 16
      s.mouth = 'grin'; s.eyes = 'happy'
      s.armF = { to: [hx + 12, hy + 24] }; s.armB = { to: [hx + 8, hy + 28] }
    }
  }
  if (t >= T.stand) {
    s = { ...s0, mouth: 'grin', eyes: 'happy', head: -6 }
    if (t >= T.phone) {
      // turns towards the phone and holds it up at arm's length
      const up = prog(t, T.phone, T.phoneUp)
      s.face = -1; s.lean = 4; s.head = -12
      const sp = place(s, SARA)
      s.armF = { to: [sp.hx - lerp(12, 38, up), sp.hy - lerp(30, 80, up)] }
    }
  }
  return {
    m, s,
    box: t >= T.box && t < T.stand ? 1 : 0,
    heart: t >= T.nod + .3 && t < T.stand ? clamp((t - T.nod - .3) * 3) : 0,
    phone: t >= T.phone ? 1 : 0,
  }
}

// ---------------------------------------------------------------- scenery
const MOUNTAINS = 'M0 312L42 288L74 300L122 246L150 262L178 238L214 276L250 258L292 212L330 250L360 236L402 268L436 230L470 252L520 206L560 246L590 232L620 250'
const SNOW = ['M122 246L112 258L124 255L131 262', 'M292 212L281 226L293 222L301 230', 'M520 206L509 220L521 216L530 224']
const GROUND = 'M0 590L60 557L120 527L190 493L260 455L330 420L400 418L470 421L540 419L566 422L578 460L590 520L604 580L620 620'
const CRACKS = ['M574 446L586 470', 'M590 520L600 540', 'M410 430L440 428', 'M488 432L512 430']
const TRAIL = 'M10 597L70 566L140 532L210 498L280 462L330 432'
function tree(x: number, y: number, h: number) {
  const w = h * .42
  return `M${x} ${y - h}L${x - w * .5} ${y - h * .55}L${x - w * .25} ${y - h * .58}L${x - w * .75} ${y - h * .2}L${x - w * .35} ${y - h * .23}L${x - w} ${y}L${x + w} ${y}L${x + w * .35} ${y - h * .23}L${x + w * .75} ${y - h * .2}L${x + w * .25} ${y - h * .58}L${x + w * .5} ${y - h * .55}Z M${x} ${y}L${x} ${y + h * .12}`
}
const TREES = [tree(34, 560, 62), tree(96, 528, 46), tree(250, 452, 38), tree(600, 400, 40)]

function Cloud({ x, y }: { x: number; y: number }) {
  return <path d={`M${x} ${y}c-14 0-18-16-4-18c2-12 22-14 26-2c8-8 24-2 20 10c10 2 8 12-2 12Z`} fill={PAPER} stroke={SOFT} strokeWidth={1.6} />
}

function Scenery({ t }: { t: number }) {
  const draw = (a: number) => ({ pathLength: 1, strokeDasharray: 1, strokeDashoffset: 1 - prog(t, a, a + .7) })
  const drift = Math.floor(t * 2) * 1.5
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <g stroke={SOFT} strokeWidth={1.4}>
        <circle cx={508} cy={104} r={26} {...draw(.1)} />
        {[0, 45, 90, 135, 180, 225, 270, 315].map(a => <path key={a} d={`M${508 + Math.cos(rad(a)) * 34} ${104 + Math.sin(rad(a)) * 34}L${508 + Math.cos(rad(a)) * 44} ${104 + Math.sin(rad(a)) * 44}`} {...draw(.2)} />)}
      </g>
      {t > .4 && <><Cloud x={90 + drift} y={92} /><Cloud x={300 + drift * .7} y={62} /></>}
      <path d={MOUNTAINS} stroke={SOFT} strokeWidth={1.6} {...draw(0)} />
      {SNOW.map((d, i) => <path key={i} d={d} stroke={SOFT} strokeWidth={1.3} {...draw(.3)} />)}
      <path d="M0 330C120 326 260 334 380 328" stroke={SOFT} strokeWidth={1.1} strokeDasharray="10 7" opacity={t > .5 ? 1 : 0} />
      <path d={GROUND + 'L0 620Z'} fill={PAPER} stroke="none" />
      <path d="M566 422L578 460L590 520L604 580L620 620L620 400Z" fill="url(#pp-h4)" stroke="none" opacity={t > .8 ? 1 : 0} />
      <path d="M0 590L60 557L120 527L190 493L260 455L330 420L330 440L260 476L190 512L120 548L60 580L0 610Z" fill="url(#pp-h4)" stroke="none" opacity={t > .8 ? .6 : 0} />
      <path d={GROUND} stroke={INK} strokeWidth={2.2} {...draw(.15)} />
      <path d={TRAIL} stroke={SOFT} strokeWidth={1.6} strokeDasharray="6 9" opacity={t > .6 ? 1 : 0} />
      {CRACKS.map((d, i) => <path key={i} d={d} stroke={SOFT} strokeWidth={1.4} {...draw(.35)} />)}
      <path d="M520 418C520 404 548 400 556 414" stroke={INK} strokeWidth={1.8} fill={PAPER} {...draw(.4)} />
      {TREES.map((d, i) => <path key={i} d={d} stroke={INK} strokeWidth={1.7} fill={PAPER} {...draw(.25 + i * .08)} />)}
      {[[360, 420], [470, 421], [80, 564]].map(([x, y], i) => <path key={i} d={`M${x} ${y}l-3 -9M${x + 3} ${y}l1 -11M${x + 6} ${y}l4 -8`} stroke={SOFT} strokeWidth={1.3} opacity={t > .7 ? 1 : 0} />)}
    </g>
  )
}

function RingBox({ at }: { at: Pt }) {
  const [x, y] = at
  return <g transform={`translate(${x - 4} ${y - 8})`} strokeLinejoin="round">
    <rect x={-7} y={0} width={14} height={9} rx={1.5} fill={PAPER} stroke={INK} strokeWidth={1.6} />
    <path d="M-7 0L-5 -8L7 -8L7 0" fill={PAPER} stroke={INK} strokeWidth={1.6} />
    <circle cx={0} cy={-1.5} r={3} fill="none" stroke={INK} strokeWidth={1.4} />
    <path d="M0 -8.5l1.6 2.6l-1.6 1.3l-1.6 -1.3Z" fill={INK} />
  </g>
}

function Sparkle({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return <path d={`M${x} ${y - 12 * s}L${x + 2.5 * s} ${y - 2.5 * s}L${x + 12 * s} ${y}L${x + 2.5 * s} ${y + 2.5 * s}L${x} ${y + 12 * s}L${x - 2.5 * s} ${y + 2.5 * s}L${x - 12 * s} ${y}L${x - 2.5 * s} ${y - 2.5 * s}Z`} fill={PAPER} stroke={INK} strokeWidth={1.5} strokeLinejoin="round" />
}

function Heart({ x, y, s }: { x: number; y: number; s: number }) {
  return <path transform={`translate(${x} ${y}) scale(${s})`} d="M0 6C-10 -2 -10 -10 -4.5 -10C-2 -10 -.5 -8 0 -6.5C.5 -8 2 -10 4.5 -10C10 -10 10 -2 0 6Z" fill="#f3c6d3" stroke={INK} strokeWidth={1.4} />
}

// ---------------------------------------------------------------- the ring close-up
function capsule(a: Pt, b: Pt, w: number, fill = PAPER) {
  return <g><path d={P([a, b])} stroke={INK} strokeWidth={w + 3.4} /><path d={P([a, b])} stroke={fill} strokeWidth={w} /></g>
}

function RingCloseUp({ t }: { t: number }) {
  const inK = prog(t, T.ring, T.ring + .4)            // Sara's hand comes in
  const mK = prog(t, T.ring + .3, T.ringOn)            // Michael brings the ring to her fingertip
  const onK = prog(t, T.ringOn, T.ringDone)            // ...and slides it on
  const outK = prog(t, T.ringDone + .1, T.ringEnd - .1)
  const sx = lerp(-160, 0, inK)
  // Sara's left hand, back of the hand towards us, fingers pointing right. Ring finger is the third one down.
  const knuck: Pt[] = [[236, 262], [246, 300], [244, 338], [232, 372]]
  const tips: Pt[] = [[376, 244], [396, 296], [388, 344], [356, 388]]
  const ring = knuck[2], tip = tips[2]
  const along = (k: number): Pt => [lerp(tip[0] + 22, ring[0] + 42, k), lerp(tip[1] + 2, ring[1] + 4, k)]
  const rp: Pt = onK > 0 ? along(onK) : [lerp(560, tip[0] + 22, mK), lerp(250, tip[1] + 2, mK)]
  const mOff = outK * 220
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <rect width={S} height={S} fill={PAPER} />
      {/* soft summit in the background */}
      <path d="M0 470C120 452 260 470 380 455C470 446 560 458 620 452" stroke={SOFT} strokeWidth={1.5} />
      <path d={MOUNTAINS} transform="translate(0 120)" stroke={SOFT} strokeWidth={1.3} opacity={.7} />
      <g transform={`translate(${sx} 0)`}>
        {/* sleeve and hand */}
        <path d="M-20 250C60 246 120 250 170 262L176 378C120 392 60 396 -20 392Z" fill="#77767a" stroke={INK} strokeWidth={2.2} />
        <path d="M30 262L40 384M90 258L96 390" stroke="#55545a" strokeWidth={1.4} strokeDasharray="5 6" />
        <path d="M170 266C200 250 232 244 252 252C262 300 262 340 248 384C220 392 196 386 176 376Z" fill={PAPER} stroke={INK} strokeWidth={2.4} />
        {/* thumb */}
        {capsule([214, 252], [300, 206], 26)}
        {knuck.map((k, i) => <g key={i}>{capsule(k, tips[i], i === 3 ? 26 : 30)}</g>)}
        {knuck.map((k, i) => <path key={'n' + i} d={`M${lerp(k[0], tips[i][0], .55)} ${lerp(k[1], tips[i][1], .55) - 9}q3 9 0 18`} stroke={SOFT} strokeWidth={1.3} />)}
      </g>
      {/* Michael's hand coming in from the top right, index finger and thumb pinching the ring */}
      {mK > 0 && <g transform={`translate(${rp[0] + mOff} ${rp[1] - mOff * .5}) rotate(-30) scale(1.45)`}>
        <path d="M150 -44L420 -44L420 50L150 50Z" fill="#dfe3e7" stroke={INK} strokeWidth={2.2} />
        <path d="M150 -44L420 -44L420 50L150 50Z" fill="url(#pp-h1)" />
        <path d="M152 -44C120 -50 92 -40 82 -22C76 -4 78 20 90 36C110 52 136 52 152 50Z" fill={PAPER} stroke={INK} strokeWidth={2.4} />
        {capsule([88, 4], [62, 10], 18)}{capsule([90, 22], [66, 30], 18)}{capsule([100, 38], [80, 46], 16)}
        {capsule([92, -18], [12, -10], 19)}
        {capsule([104, 30], [16, 10], 21)}
        <path d="M60 -22q4 8 0 16" stroke={SOFT} strokeWidth={1.3} />
      </g>}
      {/* the ring */}
      {mK > 0 && <g>
        <ellipse cx={rp[0]} cy={rp[1]} rx={11} ry={25} transform={`rotate(${-16} ${rp[0]} ${rp[1]})`} stroke={INK} strokeWidth={3.6} fill="none" />
        <path d={`M${rp[0] - 8} ${rp[1] - 28}l8 -15l8 15l-8 9Z`} fill="#eef3f6" stroke={INK} strokeWidth={2} />
      </g>}
      {t > T.ringDone && <><Sparkle x={ring[0] + 66} y={ring[1] - 66} s={1.7} /><Sparkle x={ring[0] + 104} y={ring[1] - 36} s={1} /><Sparkle x={ring[0] + 20} y={ring[1] - 44} s={.7} /></>}
    </g>
  )
}

// ---------------------------------------------------------------- the selfie sketch, traced from the photo
function SelfieLines({ k }: { k: number }) {
  const all = [...SELFIE.bg.map(d => [d, SOFT, 1.5] as const), ...SELFIE.contour.map(d => [d, INK, 2.4] as const),
    ...SELFIE.feat.map(d => [d, INK, 2.2] as const), ...SELFIE.detail.map(d => [d, INK, 1.6] as const)]
  return <g fill="none" strokeLinecap="round" strokeLinejoin="round">
    {all.map(([d, c, w], i) => <path key={i} d={d} stroke={c} strokeWidth={w} pathLength={1} strokeDasharray={1} strokeDashoffset={1 - clamp(k * 1.6 - (i / all.length) * .6)} />)}
  </g>
}

// ---------------------------------------------------------------- the component
export default function ProposalPolaroid({ play, caption = 'we said yes!', still = false, at, style }: { play: boolean; caption?: string; still?: boolean; at?: number; style?: CSSProperties }) {
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const final = still || reduce
  const [t0, setT] = useState(final ? T.end : 0)
  const t = at ?? t0
  const [run, setRun] = useState(0)
  const start = useRef<number | null>(null)

  useEffect(() => {
    if (final || !play || at !== undefined) return
    let raf = 0, last = -1
    start.current = null
    const tick = (now: number) => {
      if (start.current === null) start.current = now
      const real = (now - start.current) / 1000
      // stepped at 8 frames a second, except the smooth sketch-to-photo change at the end
      const v = real >= T.flash ? real : Math.floor(real * FPS) / FPS
      if (v !== last) { last = v; setT(Math.min(v, T.end)) }
      if (real < T.end) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [play, final, run, at])

  const frame = Math.floor(t * FPS)
  const boil = t < T.flash ? frame % 3 : 3   // the lines wobble each frame like redrawn pencil, then freeze (filter 4: grain only)
  const zoom = prog(t, T.zoom, T.zoomEnd)
  const cam = `translate(${lerp(310, 300, zoom)} ${lerp(310, 318, zoom)}) scale(${lerp(1, 2.05, zoom)}) translate(${-lerp(310, 426, zoom)} ${-lerp(310, 352, zoom)})`
  const story = t < T.pov + .4
  const closeUp = t >= T.ring && t < T.ringEnd
  const pov = prog(t, T.pov, T.povEnd)
  const flash = t >= T.flash ? clamp(1 - (t - T.flash) / .5) : 0
  const reveal = clamp((t - T.reveal) / (T.revealEnd - T.reveal))
  const ps = poses(t)
  const phoneAt = (() => { const p = place(ps.s, SARA); const a = p.s.arm(ps.s.armF, p.hx, p.hy)[1]; return [p.hx + a[0] * ps.s.face, p.hy + a[1]] as Pt })()

  return (
    <figure className="polaroid" style={style}>
      <div className="polaroid-pic">
        <svg viewBox={`0 0 ${S} ${S}`} role="img" aria-label="A hand-drawn animation: Sara and Michael hike to a mountain summit, Michael kneels and proposes, Sara says yes, he puts the ring on her finger, and they take a selfie that turns into the real photo.">
          <defs>
            {[1, 2, 3, 4].map(seed => <filter key={seed} id={`boil${seed}`} x="-5%" y="-5%" width="110%" height="110%">
              {seed < 4 && <><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves={2} seed={seed * 7} />
              <feDisplacementMap in="SourceGraphic" scale={2.6} result="d" /></>}
              {/* graphite grain: little gaps in every stroke, like pencil on paper */}
              <feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves={1} seed={seed} result="n" />
              <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.7 1.6" result="a" />
              <feComposite in={seed < 4 ? 'd' : 'SourceGraphic'} in2="a" operator="in" />
            </filter>)}
            {/* pencil hatching: light (Michael's jacket), cross-hatch (Sara's jacket), dense (pants, hair) */}
            <pattern id="pp-h1" patternUnits="userSpaceOnUse" width={4.5} height={4.5} patternTransform="rotate(38)"><path d="M0 0V4.5" stroke={INK} strokeWidth={.8} opacity={.45} /></pattern>
            <pattern id="pp-h2" patternUnits="userSpaceOnUse" width={3.6} height={3.6} patternTransform="rotate(38)"><path d="M0 0V3.6M0 0H3.6" stroke={INK} strokeWidth={.8} opacity={.5} /></pattern>
            <pattern id="pp-h3" patternUnits="userSpaceOnUse" width={2.6} height={2.6} patternTransform="rotate(-32)"><path d="M0 0V2.6" stroke={INK} strokeWidth={.9} opacity={.65} /></pattern>
            <pattern id="pp-h4" patternUnits="userSpaceOnUse" width={7} height={7} patternTransform="rotate(55)"><path d="M0 0V7" stroke={SOFT} strokeWidth={1} opacity={.6} /></pattern>
            <filter id="pp-ragged" x="-20%" y="-20%" width="140%" height="140%">
              <feTurbulence type="fractalNoise" baseFrequency=".022" numOctaves={3} seed={4} />
              <feDisplacementMap in="SourceGraphic" scale={90} />
              <feGaussianBlur stdDeviation={10} />
            </filter>
            <filter id="pp-tone">
              <feColorMatrix type="saturate" values={String(clamp(reveal * 1.6 - .5))} />
              <feComponentTransfer>{(['R', 'G', 'B'] as const).map(c => { const k = clamp(reveal * 1.5); const F = c === 'R' ? feFuncR : c === 'G' ? feFuncG : feFuncB; return <F key={c} type="linear" slope={String(lerp(.45, 1, k))} intercept={String(lerp(.5, 0, k))} /> })}</feComponentTransfer>
            </filter>
            <mask id="pp-reveal" maskUnits="userSpaceOnUse" x={0} y={0} width={S} height={S}>
              <rect width={S} height={S} fill="#fff" opacity={clamp(reveal * 2.2) * .55} />
              <g filter="url(#pp-ragged)">
                <circle cx={214} cy={320} r={ease(reveal * 1.25 - .12) * 470} fill="#fff" />
                <circle cx={300} cy={190} r={ease(reveal * 1.25 - .2) * 420} fill="#fff" />
                <circle cx={350} cy={480} r={ease(reveal * 1.3 - .25) * 380} fill="#fff" />
              </g>
            </mask>
          </defs>
          <rect width={S} height={S} fill={PAPER} />

          {!final && <g filter={`url(#boil${boil + 1})`}>
            {story && !closeUp && <g opacity={t >= T.pov ? 1 - pov : 1}>
              <g transform={cam}>
                <Scenery t={t} />
                {ps.heart > 0 && <Heart x={418} y={252 - ps.heart * 10} s={.5 + ps.heart * .5} />}
                <Person p={ps.s} w={SARA} extra={ps.phone ? hand => <rect x={hand[0] - 4} y={hand[1] - 13} width={9} height={16} rx={2} fill={INK} /> : undefined} />
                <Person p={ps.m} w={MICHAEL} extra={ps.box ? hand => <RingBox at={[hand[0], hand[1]]} /> : undefined} />
              </g>
            </g>}
            {closeUp && <RingCloseUp t={t} />}
            {t >= T.pov && <g>
              {/* the phone screen grows into the whole picture */}
              <g transform={`translate(${lerp(phoneAt[0], 0, pov)} ${lerp(phoneAt[1], 0, pov)}) scale(${lerp(.04, 1, pov)})`}>
                <rect width={S} height={S} fill={PAPER} />
                <SelfieLines k={clamp((t - T.pov) / (T.flash - T.pov))} />
                {t < T.flash && <g fill="none" stroke={INK} strokeWidth={2}>
                  <rect x={8} y={8} width={S - 16} height={S - 16} rx={34} />
                  <circle cx={S / 2} cy={S - 54} r={22} fill={PAPER} /><circle cx={S / 2} cy={S - 54} r={15} />
                </g>}
              </g>
            </g>}
          </g>}

          {/* the real photo comes through the sketch, first in pencil greys, then in colour */}
          {(t >= T.reveal || final) && <g mask={final ? undefined : 'url(#pp-reveal)'}>
            <image href={photoSrc} width={S} height={S} filter={final ? undefined : 'url(#pp-tone)'} preserveAspectRatio="xMidYMid slice" />
          </g>}
          {!final && t >= T.reveal && t < T.end && <g opacity={1 - reveal}><SelfieLines k={1} /></g>}
          {flash > 0 && <rect width={S} height={S} fill="#fff" opacity={flash} />}
        </svg>
      </div>
      <figcaption style={{ opacity: final || t >= T.revealEnd - .6 ? 1 : 0 }}>{caption}</figcaption>
      {!final && t >= T.end && <button type="button" className="polaroid-replay" onClick={e => { e.stopPropagation(); setT(0); setRun(r => r + 1) }} aria-label="Play the animation again">↻</button>}
    </figure>
  )
}

/** /proposal: the animation on its own page (add ?t=12 to freeze on a moment). */
export function ProposalDemo() {
  const q = new URLSearchParams(location.search).get('t')
  return <div className="pp-demo"><ProposalPolaroid play at={q === null ? undefined : Number(q)} /></div>
}
