import type { HubCartesianLayout } from "./cartesian"

export function HubCartesianAxes({
  layout,
  categories,
  xFor,
  format,
  yAxisLabel,
  xAxisLabel,
}: {
  layout: HubCartesianLayout
  categories: readonly string[]
  xFor: (index: number) => number
  format: (value: number) => string
  yAxisLabel?: string
  xAxisLabel?: string
}) {
  const { left, top, plotWidth, plotHeight, ticks, labelStep, y } = layout
  const baseline = top + plotHeight

  return (
    <g aria-hidden="true">
      {ticks.map((tick) => (
        <g key={tick}>
          <line
            className={tick === 0 ? "hub-chart__baseline" : "hub-chart__gridline"}
            x1={left}
            x2={left + plotWidth}
            y1={y(tick)}
            y2={y(tick)}
          />
          <text className="hub-chart__tick" x={left - 8} y={y(tick)} dy="0.32em" textAnchor="end">
            {format(tick)}
          </text>
        </g>
      ))}
      {categories.map((category, index) =>
        index % labelStep === 0 ? (
          <text
            key={category}
            className="hub-chart__tick"
            x={xFor(index)}
            y={baseline + 18}
            textAnchor="middle"
          >
            {category}
          </text>
        ) : null,
      )}
      {yAxisLabel ? (
        <text
          className="hub-chart__axis-label"
          transform={`translate(12 ${top + plotHeight / 2}) rotate(-90)`}
          textAnchor="middle"
        >
          {yAxisLabel}
        </text>
      ) : null}
      {xAxisLabel ? (
        <text
          className="hub-chart__axis-label"
          x={left + plotWidth / 2}
          y={layout.height - 4}
          textAnchor="middle"
        >
          {xAxisLabel}
        </text>
      ) : null}
    </g>
  )
}
