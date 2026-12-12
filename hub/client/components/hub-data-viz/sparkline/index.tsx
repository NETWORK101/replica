import type { CSSProperties } from "react"

import { formatHubValue } from "../format"
import type { HubValueFormat } from "../format"
import { hubMarkerPath } from "../geometry"
import { hubDataVizColor } from "../palette"
import type { HubDataVizHue } from "../palette"

import "../styles.css"

type Props = {
  values: readonly (number | null)[]
  /** Names the trend, such as "Builds per week, last 8 weeks". */
  label: string
  valueFormat?: HubValueFormat
  locale?: string
  hue?: HubDataVizHue
  width?: number
  height?: number
  className?: string
}

/** A word-sized trend line. Its accessible name states the first, last, lowest, and highest values. */
export function HubSparkline({
  values,
  label,
  valueFormat,
  locale,
  hue = "blue",
  width = 120,
  height = 32,
  className,
}: Props) {
  const present = values.filter((value): value is number => value != null)
  if (present.length === 0) return null

  function format(value: number) {
    return formatHubValue(value, valueFormat, locale)
  }

  const min = Math.min(...present)
  const max = Math.max(...present)
  const pad = 4
  function x(index: number) {
    return values.length > 1 ? pad + ((width - pad * 2) * index) / (values.length - 1) : width / 2
  }
  function y(value: number) {
    return max === min ? height / 2 : pad + (height - pad * 2) * (1 - (value - min) / (max - min))
  }
  const path = values
    .map((value, index) => (value == null ? null : `${x(index)},${y(value)}`))
    .reduce<string>((d, point, index) => {
      if (point == null) return d
      return `${d}${index === 0 || values[index - 1] == null ? "M" : "L"}${point}`
    }, "")
  const lastIndex = values.findLastIndex((value) => value != null)
  const last = values[lastIndex] ?? 0
  const description = `${label}: from ${format(present[0] ?? 0)} to ${format(last)}, low ${format(min)}, high ${format(max)}`

  return (
    <svg
      className={`hub-data-viz hub-sparkline${className ? ` ${className}` : ""}`}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={description}
      style={{ "--hub-series-color": hubDataVizColor(hue) } as CSSProperties}
    >
      <path className="hub-chart__line" d={path} />
      <path className="hub-chart__marker" d={hubMarkerPath("circle", x(lastIndex), y(last), 2.5)} />
    </svg>
  )
}
