import { HubSeriesSwatch } from "./marks"
import type { HubChartTooltipState } from "./use-chart-marks"

export function HubChartTooltip({
  tooltip,
  width,
}: {
  tooltip: HubChartTooltipState | null
  width: number
}) {
  if (!tooltip) return null
  let align = "center"
  if (tooltip.x < 90) align = "start"
  else if (tooltip.x > width - 90) align = "end"

  return (
    // The focused mark's accessible name already carries this text.
    <div
      className={`hub-chart__tooltip hub-chart__tooltip--${align}${tooltip.y < 96 ? " hub-chart__tooltip--below" : ""}`}
      style={{ left: tooltip.x, top: tooltip.y }}
      aria-hidden="true"
    >
      <span className="hub-chart__tooltip-heading">{tooltip.content.heading}</span>
      {tooltip.content.rows.map((row) => (
        <span key={row.label} className="hub-chart__tooltip-row">
          {row.style ? <HubSeriesSwatch style={row.style} kind={row.kind ?? "area"} /> : null}
          <span>{row.label}</span>
          <span className="hub-chart__tooltip-value">{row.value}</span>
        </span>
      ))}
    </div>
  )
}
