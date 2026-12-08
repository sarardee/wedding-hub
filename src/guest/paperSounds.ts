// Soft paper sounds made on the fly with the Web Audio API (no audio files to download).
// Everything is quiet on purpose: a wax seal popping, a flap lifting, paper sliding and unfolding.

let ctx: AudioContext | null = null
let muted = typeof localStorage !== 'undefined' && localStorage.getItem('invite-sound') === 'off'

export const sound = {
  get muted() { return muted },
  setMuted(v: boolean) { muted = v; try { localStorage.setItem('invite-sound', v ? 'off' : 'on') } catch { /* private mode */ } },
  /** Call from a tap or click: browsers only allow sound after the guest interacts. */
  unlock() {
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (!ctx && AC) ctx = new AC()
      ctx?.resume()
    } catch { ctx = null }
  },
  pop() { if (ready()) { thump(); rustle(.08, 3200, .05) } },
  flap() { if (ready()) rustle(.45, 2200, .05) },
  slide() { if (ready()) rustle(.8, 1500, .035, true) },
  unfold() { if (ready()) crinkle(.55) },
}

function ready() { return !muted && !!ctx && ctx.state === 'running' }

function noise(seconds: number) {
  const c = ctx!
  const buf = c.createBuffer(1, Math.ceil(c.sampleRate * seconds), c.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  const src = c.createBufferSource(); src.buffer = buf
  return src
}

/** A breathy paper swish: filtered noise with a soft swell. */
function rustle(seconds: number, freq: number, vol: number, smooth = false) {
  const c = ctx!, t = c.currentTime
  const src = noise(seconds)
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = smooth ? .6 : 1.1
  const g = c.createGain()
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(vol, t + seconds * .3)
  g.gain.exponentialRampToValueAtTime(.0005, t + seconds)
  src.connect(bp).connect(g).connect(c.destination)
  src.start(t); src.stop(t + seconds)
}

/** Paper unfolding: a few small crackles on top of a swish. */
function crinkle(seconds: number) {
  rustle(seconds, 2600, .04)
  const c = ctx!
  for (let i = 0; i < 7; i++) {
    const at = c.currentTime + Math.random() * seconds * .8
    const src = noise(.03)
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500 + Math.random() * 2500
    const g = c.createGain()
    g.gain.setValueAtTime(.05 + Math.random() * .04, at); g.gain.exponentialRampToValueAtTime(.0005, at + .03)
    src.connect(hp).connect(g).connect(c.destination)
    src.start(at); src.stop(at + .04)
  }
}

/** The wax seal letting go: a small, low knock. */
function thump() {
  const c = ctx!, t = c.currentTime
  const o = c.createOscillator(); o.type = 'sine'
  o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(60, t + .14)
  const g = c.createGain(); g.gain.setValueAtTime(.12, t); g.gain.exponentialRampToValueAtTime(.0005, t + .16)
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + .18)
}
