import type { CSSProperties } from "react"

import { hubMarkerPath, hubPatternId, useHubChartId } from "./geometry"
import type { HubDataVizPattern, HubDataVizSeriesStyle } from "./palette"

function patternInk(pattern: HubDataVizPattern) {
  switch (pattern) {
    case "solid":
      return null
    case "diagonal":
      return <path className="hub-chart__pattern-ink" d="M-1,1 l2,-2 M0,6 l6,-6 M5,7 l2,-2" />
    case "dots":
      return <circle className="hub-chart__pattern-dot" cx="3" cy="3" r="1.1" />
    case "crosshatch":
      return <path className="hub-chart__pattern-ink" d="M0,0 l6,6 M6,0 l-6,6" />
    case "horizontal":
      return <path className="hub-chart__pattern-ink" d="M0,3 h6" />
    case "vertical":
      return <path className="hub-chart__pattern-ink" d="M3,0 v6" />
  }
}

/** Pattern fills for each series. Place inside an SVG's `<defs>`. */
export function HubPatternDefs({
  prefix,
  styles,
}: {
  prefix: string
  styles: readonly HubDataVizSeriesStyle[]
}) {
  return (
    <>
      {styles.map((style, index) => (
        <pattern
          key={index}
          id={hubPatternId(prefix, index)}
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          style={{ "--hub-series-color": style.color } as CSSProperties}
        >
          <rect className="hub-chart__pattern-bg" width="6" height="6" />
          {patternInk(style.pattern)}
        </pattern>
      ))}
    </>
  )
}

/** A legend or table swatch showing the series' pattern, marker, and line style. */
export function HubSeriesSwatch({
  style,
  kind,
}: {
  style: HubDataVizSeriesStyle
  kind: "area" | "line"
}) {
  const id = useHubChartId()

  return (
    <svg
      className="hub-chart__swatch"
      width="24"
      height="16"
      viewBox="0 0 24 16"
      aria-hidden="true"
      focusable="false"
      style={{ "--hub-series-color": style.color } as CSSProperties}
    >
      {kind === "area" ? (
        <>
          <defs>
            <HubPatternDefs prefix={id} styles={[style]} />
          </defs>
          <rect
            className="hub-chart__swatch-area"
            x="3"
            y="1"
            width="18"
            height="14"
            rx="2"
            fill={`url(#${hubPatternId(id, 0)})`}
          />
        </>
      ) : (
        <>
          <path className="hub-chart__swatch-line" d="M1,8 H23" strokeDasharray={style.dash} />
          <path className="hub-chart__marker" d={hubMarkerPath(style.marker, 12, 8, 4)} />
        </>
      )}
    </svg>
  )
}
