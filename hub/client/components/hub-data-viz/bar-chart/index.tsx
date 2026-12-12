import type { CSSProperties } from "react"

import {
  hubCartesianEmpty,
  hubCartesianFormatter,
  hubCartesianLayout,
  hubCartesianLegend,
  hubCartesianTable,
} from "../cartesian"
import type { HubCartesianChartProps } from "../cartesian"
import { HubCartesianAxes } from "../cartesian-axes"
import { HubChartFrame } from "../chart-frame"
import { HubChartTooltip } from "../chart-tooltip"
import { hubPatternId, useHubChartId } from "../geometry"
import { HubPatternDefs } from "../marks"
import { hubSeriesStyle } from "../palette"
import { useHubChartMarks } from "../use-chart-marks"
import { useHubChartWidth } from "../use-chart-width"

/** Compares values across categories. Several series render as grouped bars. */
export function HubBarChart({
  categories,
  series,
  valueFormat,
  locale,
  yAxisLabel,
  xAxisLabel,
  categoryLabel = "Category",
  height = 240,
  ...frameProps
}: HubCartesianChartProps) {
  const id = useHubChartId()
  const [canvasRef, width] = useHubChartWidth()
  const format = hubCartesianFormatter(valueFormat, locale)
  const styles = series.map((item, index) => hubSeriesStyle(index, item.hue))
  const grid = series.map((item) => categories.map((_, index) => item.values[index] != null))
  const { markProps, tooltip } = useHubChartMarks(grid)
  const maxValue = Math.max(0, ...series.flatMap((item) => item.values.map((value) => value ?? 0)))
  const layout = hubCartesianLayout({
    width,
    height,
    categories,
    maxValue,
    format,
    yAxisLabel,
    xAxisLabel,
  })
  const band = layout.plotWidth / Math.max(1, categories.length)
  const barWidth = Math.min(48, (band * 0.72) / Math.max(1, series.length))
  const baseline = layout.y(0)

  function center(index: number) {
    return layout.left + band * (index + 0.5)
  }

  return (
    <HubChartFrame
      {...frameProps}
      id={id}
      empty={hubCartesianEmpty(categories, series)}
      skeleton="bars"
      legend={series.length > 1 ? hubCartesianLegend(series, "area") : undefined}
      table={hubCartesianTable(categoryLabel, categories, series, format)}
    >
      <div ref={canvasRef} className="hub-chart__canvas">
        <svg
          className="hub-chart__svg"
          width={width}
          height={height}
          role="group"
          aria-roledescription="bar chart"
          aria-labelledby={`${id}-title`}
        >
          <defs>
            <HubPatternDefs prefix={id} styles={styles} />
          </defs>
          <HubCartesianAxes
            layout={layout}
            categories={categories}
            xFor={center}
            format={format}
            yAxisLabel={yAxisLabel}
            xAxisLabel={xAxisLabel}
          />
          {series.map((item, row) => {
            const style = styles[row] ?? hubSeriesStyle(row)

            return categories.map((category, col) => {
              const value = item.values[col]
              if (value == null) return null
              const top = Math.min(layout.y(value), baseline - 1)
              const x = center(col) - (barWidth * series.length) / 2 + barWidth * row
              const formatted = format(value)

              return (
                <g
                  key={`${row}:${col}`}
                  {...markProps(row, col, {
                    label: `${frameProps.title}, ${category}, ${item.name}: ${formatted}`,
                    x: x + barWidth / 2,
                    y: top,
                    tooltip: {
                      heading: category,
                      rows: [{ label: item.name, value: formatted, style }],
                    },
                  })}
                  style={{ "--hub-series-color": style.color } as CSSProperties}
                >
                  <rect
                    className="hub-chart__bar"
                    x={x + 1}
                    y={top}
                    width={Math.max(1, barWidth - 2)}
                    height={baseline - top}
                    fill={`url(#${hubPatternId(id, row)})`}
                  />
                </g>
              )
            })
          })}
        </svg>
        <HubChartTooltip tooltip={tooltip} width={width} />
      </div>
    </HubChartFrame>
  )
}
