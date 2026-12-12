import { useId } from "react"
import type { CSSProperties } from "react"

import { HubVisuallyHidden } from "../../hub-visually-hidden"
import { formatHubValue } from "../format"
import type { HubValueFormat } from "../format"
import { hubDataVizColor } from "../palette"
import type { HubDataVizHue } from "../palette"

import "../styles.css"

type Props = {
  label: string
  value: number
  max?: number
  /** Draws a marker and states the target in words. */
  target?: number
  valueFormat?: HubValueFormat
  locale?: string
  hue?: HubDataVizHue
  loading?: boolean
  className?: string
}

/** Progress toward a known maximum, such as tasks done or budget used. */
export function HubProgressMeter({
  label,
  value,
  max = 100,
  target,
  valueFormat,
  locale,
  hue = "blue",
  loading = false,
  className,
}: Props) {
  const labelId = useId()
  function format(amount: number) {
    return formatHubValue(amount, valueFormat, locale)
  }
  function ratio(amount: number) {
    return Math.min(1, Math.max(0, max > 0 ? amount / max : 0))
  }
  const share = formatHubValue(ratio(value), { style: "percent" }, locale)
  const valueText = `${format(value)} of ${format(max)} (${share})${
    target == null ? "" : `, target ${format(target)}`
  }`

  return (
    <div
      className={`hub-data-viz hub-meter${className ? ` ${className}` : ""}`}
      aria-busy={loading || undefined}
      style={{ "--hub-series-color": hubDataVizColor(hue) } as CSSProperties}
    >
      <div className="hub-meter__header">
        <span id={labelId} className="hub-meter__label">
          {label}
        </span>
        {loading ? null : (
          <span className="hub-meter__value" aria-hidden="true">
            {format(value)} <span className="hub-meter__max">of {format(max)}</span>
          </span>
        )}
      </div>
      {loading ? (
        <span role="status" className="hub-meter__track hub-chart__skeleton-line">
          <HubVisuallyHidden>Loading {label}</HubVisuallyHidden>
        </span>
      ) : (
        <>
          <div
            role="meter"
            aria-labelledby={labelId}
            aria-valuemin={0}
            aria-valuemax={max}
            aria-valuenow={value}
            aria-valuetext={valueText}
            className="hub-meter__track"
          >
            <span className="hub-meter__fill" style={{ width: `${ratio(value) * 100}%` }} />
            {target == null ? null : (
              <span className="hub-meter__target" style={{ left: `${ratio(target) * 100}%` }} />
            )}
          </div>
          {target == null ? null : (
            <span className="hub-meter__note" aria-hidden="true">
              Target {format(target)} ·{" "}
              {value >= target ? "Met" : `${format(target - value)} to go`}
            </span>
          )}
        </>
      )}
    </div>
  )
}
