import { CSSProperties, ReactNode, useLayoutEffect, useRef } from 'react'

/** An SVG doodle whose strokes "draw themselves" once `on` is true. */
export function Doodle({ on, delay = 0, dur = 1.4, viewBox, style, children, className = '' }: {
  on: boolean; delay?: number; dur?: number; viewBox: string; style?: CSSProperties; children: ReactNode; className?: string
}) {
  const ref = useRef<SVGSVGElement>(null)
  useLayoutEffect(() => {
    const svg = ref.current
    if (!svg) return
    svg.querySelectorAll<SVGGeometryElement>('path,circle,line,polyline').forEach((el, i) => {
      const len = Math.ceil(el.getTotalLength?.() || 300) + 2
      el.style.setProperty('--len', String(len))
      el.style.setProperty('--d', `${delay + i * 0.12}s`)
      el.style.setProperty('--dur', `${dur}s`)
    })
    svg.style.setProperty('--fd', `${delay + dur}s`)
  }, [delay, dur])
  return (
    <svg ref={ref} className={`dood draw ${on ? 'on' : ''} ${className}`} viewBox={viewBox} style={style} aria-hidden="true">
      {children}
    </svg>
  )
}

export const Sparkle = (p: { on: boolean; delay?: number; style?: CSSProperties }) => (
  <Doodle viewBox="0 0 60 60" dur={0.6} {...p}><path d="M30 6v14M30 40v14M6 30h14M40 30h14" /></Doodle>
)

export const Glasses = (p: { on: boolean; delay?: number; style?: CSSProperties }) => (
  <Doodle viewBox="0 0 90 110" {...p}>
    <path d="M18 8h26c2 16-2 30-13 32C20 38 16 24 18 8Z" /><path d="M31 40v40M20 82c6-3 16-3 22 0" /><path d="M22 20c6 3 14 3 20 0" />
    <path d="M56 22h26c1 16-3 29-13 31-11-2-15-15-13-31Z" transform="rotate(14 69 40)" />
    <path d="M66 55l-7 38M58 95c6-1 14 1 19 5" transform="rotate(14 69 70)" /><path d="M47 6l3-6M53 10l6-3M42 4l-2-4" />
  </Doodle>
)

export const Flower = (p: { on: boolean; delay?: number; style?: CSSProperties }) => (
  <Doodle viewBox="0 0 70 80" {...p}>
    <path d="M35 78C34 56 30 40 20 26M33 54c8-6 16-8 26-6M28 40c-8-6-16-6-22-2" />
    <g className="fill" stroke="none">
      <circle cx="18" cy="22" r="6" fill="#ffcae0" /><circle cx="24" cy="18" r="5" fill="#ffcae0" />
      <circle cx="20" cy="20" r="2.2" fill="#f4f0a3" /><circle cx="60" cy="47" r="5" fill="#f4f0a3" /><circle cx="60" cy="47" r="1.8" fill="#0c1f17" />
    </g>
  </Doodle>
)

export const Rings = (p: { on: boolean; delay?: number; style?: CSSProperties }) => (
  <Doodle viewBox="0 0 100 70" {...p}>
    <circle cx="36" cy="40" r="22" /><circle cx="62" cy="40" r="22" />
    <path d="M30 14l6-10 6 10-6 5z" /><path d="M78 10l4-6M84 16l7-2M74 6l-1-6" />
  </Doodle>
)

export const Heart = (p: { on: boolean; delay?: number; style?: CSSProperties }) => (
  <Doodle viewBox="0 0 60 56" {...p}>
    <path d="M30 50C10 36 4 26 6 16c2-9 14-12 24 0 10-12 22-9 24 0 2 10-4 20-24 34Z" />
  </Doodle>
)

export const Squiggle = (p: { on: boolean; delay?: number; style?: CSSProperties }) => (
  <Doodle viewBox="0 0 160 20" dur={1} {...p}>
    <path d="M4 12c10-10 18 8 28 0s18-8 28 0 18 8 28 0 18-8 28 0 18 8 28 0" />
  </Doodle>
)

export const Disco = (p: { on: boolean; delay?: number; style?: CSSProperties }) => (
  <Doodle viewBox="0 0 70 90" {...p}>
    <path d="M35 2v16" /><circle cx="35" cy="46" r="27" />
    <path d="M9 38h52M9 54h52M15 26h40M15 66h40M35 19v54M22 22c-6 14-6 34 0 48M48 22c6 14 6 34 0 48" />
  </Doodle>
)
