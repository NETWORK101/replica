import { useEffect, useId, useRef, useState } from "react"

import { ensembleRibbon } from "@components/ensemble-mark/geometry"

const rest = ensembleRibbon(0)

/**
 * The Ensemble mark at hero scale. It uses the same geometry and the same two-clock drift as
 * EnsembleMark, but sweeps through a wider part of the twist, so the band turns over fully. Its
 * agent face (green) and human face (violet) take turns facing the viewer. Reduced motion holds
 * the rest pose. Continuous motion gets a pause control (WCAG 2.2.2).
 */
export function RibbonHero() {
  const root = useRef<SVGSVGElement>(null)
  const clock = useRef<{ pause(): unknown; play(): unknown } | null>(null)
  const [moving] = useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches)
  const [paused, setPaused] = useState(false)
  const id = `ap-ribbon-${useId().replace(/[^a-zA-Z0-9]/g, "")}`

  useEffect(() => {
    const svg = root.current
    if (!svg || !moving) return
    let disposed = false
    let dispose: (() => void) | null = null

    void import("animejs").then(({ createTimer }) => {
      if (disposed) return
      const lines = Array.from(svg.querySelectorAll<SVGLineElement>(".ap-ribbon__hatch line"))
      const [edgeA, edgeB] = Array.from(
        svg.querySelectorAll<SVGPolylineElement>(".ap-ribbon__edge"),
      )

      const timer = createTimer({
        loop: true,
        duration: 11000 * 13700,
        onUpdate: (t) => {
          const time = t.currentTime
          // Wider than the small mark (±0.7): ±1.6 rad lets the band flip, so both faces get a turn.
          const phase = 1.6 * Math.sin((time / 11000) * Math.PI * 2)
          const sway = Math.sin((time / 13700) * Math.PI * 2)
          const ribbon = ensembleRibbon(phase, sway)
          ribbon.lines.forEach((line, index) => {
            const element = lines[index]
            if (!element) return
            element.setAttribute("x1", String(line.x1))
            element.setAttribute("y1", String(line.y1))
            element.setAttribute("x2", String(line.x2))
            element.setAttribute("y2", String(line.y2))
            element.setAttribute("stroke-opacity", String(line.opacity))
            element.setAttribute("class", `ap-ribbon__line--${line.face}`)
          })
          edgeA?.setAttribute("points", ribbon.edgeA)
          edgeB?.setAttribute("points", ribbon.edgeB)
        },
      })
      clock.current = timer
      dispose = () => {
        timer.cancel()
        clock.current = null
      }
    })

    return () => {
      disposed = true
      dispose?.()
    }
  }, [moving])

  function togglePaused() {
    const next = !paused
    setPaused(next)
    if (next) clock.current?.pause()
    else clock.current?.play()
  }

  return (
    <div className="ap-ribbon">
      <svg
        ref={root}
        viewBox="0 0 120 120"
        aria-hidden="true"
        focusable="false"
        className="ap-ribbon__figure"
      >
        <defs>
          <radialGradient id={`${id}-glass`} cx="0.42" cy="0.4" r="0.62">
            <stop offset="0.66" className="ap-ribbon__glass-light" />
            <stop offset="1" className="ap-ribbon__glass-shade" />
          </radialGradient>
          <clipPath id={`${id}-clip`}>
            <circle cx="60" cy="60" r="52" />
          </clipPath>
        </defs>
        <circle cx="60" cy="60" r="52" fill={`url(#${id}-glass)`} className="ap-ribbon__glass" />
        {/* Orbit rings: the seats, circling the shared work. */}
        <circle cx="60" cy="60" r="57" className="ap-ribbon__orbit" />
        <g clipPath={`url(#${id}-clip)`}>
          <g className="ap-ribbon__hatch">
            {rest.lines.map((line, index) => (
              <line
                key={index}
                x1={line.x1}
                y1={line.y1}
                x2={line.x2}
                y2={line.y2}
                strokeOpacity={line.opacity}
                className={`ap-ribbon__line--${line.face}`}
              />
            ))}
          </g>
          <polyline points={rest.edgeA} className="ap-ribbon__edge" />
          <polyline points={rest.edgeB} className="ap-ribbon__edge" />
        </g>
      </svg>
      {moving ? (
        <button
          type="button"
          className="ap-ribbon__toggle"
          aria-pressed={paused}
          onClick={togglePaused}
        >
          {paused ? "Play motion" : "Pause motion"}
        </button>
      ) : null}
    </div>
  )
}
