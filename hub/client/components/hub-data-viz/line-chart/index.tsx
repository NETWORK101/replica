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
import { hubMarkerPath, useHubChartId } from "../geometry"
import { hubSeriesStyle } from "../palette"
import { useHubChartMarks } from "../use-chart-marks"
import { useHubChartWidth } from "../use-chart-width"

export interface HubChartThreshold {
  value: number
  /** Names the line in the chart and table, such as "Target". */
  label: string
}

type Props = HubCartesianChartProps & {
  /** Fills the area under each line. Best with one or two series. */
  area?: boolean
  threshold?: HubChartThreshold
}

interface Point {
  x: number
  y: number
}

const POINT_INSET = 14

/** Shows a trend over ordered categories such as days or weeks. */
export function HubLineChart({
  categories,
  series,
  valueFormat,
  locale,
  yAxisLabel,
  xAxisLabel,
  categoryLabel = "Category",
  height = 240,
  area = false,
  threshold,
  ...frameProps
}: Props) {
  const id = useHubChartId()
  const [canvasRef, width] = useHubChartWidth()
  const format = hubCartesianFormatter(valueFormat, locale)
  const styles = series.map((item, index) => hubSeriesStyle(index, item.hue))
  const grid = series.map((item) => categories.map((_, index) => item.values[index] != null))
  const { markProps, tooltip } = useHubChartMarks(grid)
  const maxValue = Math.max(
    0,
    threshold?.value ?? 0,
    ...series.flatMap((item) => item.values.map((value) => value ?? 0)),
  )
  const layout = hubCartesianLayout({
    width,
    height,
    categories,
    maxValue,
    format,
    yAxisLabel,
    xAxisLabel,
  })
  const span = layout.plotWidth - POINT_INSET * 2
  const baseline = layout.y(0)
  const baseTable = hubCartesianTable(categoryLabel, categories, series, format)
  const table = threshold
    ? {
        columns: [...baseTable.columns, threshold.label],
        rows: baseTable.rows.map((row) => [...row, format(threshold.value)]),
      }
    : baseTable

  function xFor(index: number) {
    const offset = categories.length > 1 ? (span * index) / (categories.length - 1) : span / 2
    return layout.left + POINT_INSET + offset
  }

  // Missing values break the line into separate runs instead of drawing through the gap.
  function runs(values: readonly (number | null)[]) {
    const result: Point[][] = []
    let run: Point[] = []
    for (const [index, value] of values.entries()) {
      if (value == null) {
        if (run.length) result.push(run)
        run = []
      } else run.push({ x: xFor(index), y: layout.y(value) })
    }
    if (run.length) result.push(run)
    return result
  }

  return (
    <HubChartFrame
      {...frameProps}
      id={id}
      empty={hubCartesianEmpty(categories, series)}
      skeleton="line"
      legend={series.length > 1 ? hubCartesianLegend(series, "line") : undefined}
      table={table}
    >
      <div ref={canvasRef} className="hub-chart__canvas">
        <svg
          className="hub-chart__svg"
          width={width}
          height={height}
          role="group"
          aria-roledescription="line chart"
          aria-labelledby={`${id}-title`}
        >
          <HubCartesianAxes
            layout={layout}
            categories={categories}
            xFor={xFor}
            format={format}
            yAxisLabel={yAxisLabel}
            xAxisLabel={xAxisLabel}
          />
          <g aria-hidden="true">
            {series.map((item, row) => {
              const style = styles[row] ?? hubSeriesStyle(row)

              return runs(item.values).map((run, runIndex) => {
                const first = run[0]
                const last = run[run.length - 1]
                if (!first || !last) return null
                const line = run.map((point) => `${point.x},${point.y}`).join("L")

                return (
                  <g
                    key={`${row}:${runIndex}`}
                    style={{ "--hub-series-color": style.color } as CSSProperties}
                  >
                    {area ? (
                      <path
                        className="hub-chart__area"
                        d={`M${first.x},${baseline}L${line}L${last.x},${baseline}Z`}
                      />
                    ) : null}
                    <path className="hub-chart__line" d={`M${line}`} strokeDasharray={style.dash} />
                  </g>
                )
              })
            })}
            {threshold ? (
              <g className="hub-chart__threshold">
                <line
                  x1={layout.left}
                  x2={layout.left + layout.plotWidth}
                  y1={layout.y(threshold.value)}
                  y2={layout.y(threshold.value)}
                />
                <text
                  x={layout.left + layout.plotWidth}
                  y={layout.y(threshold.value) - 6}
                  textAnchor="end"
                >
                  {threshold.label}: {format(threshold.value)}
                </text>
              </g>
            ) : null}
          </g>
          {series.map((item, row) => {
            const style = styles[row] ?? hubSeriesStyle(row)

            return categories.map((category, col) => {
              const value = item.values[col]
              if (value == null) return null
              const x = xFor(col)
              const y = layout.y(value)
              const formatted = format(value)

              return (
                <g
                  key={`${row}:${col}`}
                  {...markProps(row, col, {
                    label: `${frameProps.title}, ${category}, ${item.name}: ${formatted}`,
                    x,
                    y: y - 6,
                    tooltip: {
                      heading: category,
                      rows: [
                        ...series.map((other, index) => ({
                          label: other.name,
                          value: format(other.values[col] ?? null),
                          style: styles[index],
                          kind: "line" as const,
                        })),
                        ...(threshold
                          ? [{ label: threshold.label, value: format(threshold.value) }]
                          : []),
                      ],
                    },
                  })}
                  style={{ "--hub-series-color": style.color } as CSSProperties}
                >
                  <circle className="hub-chart__hit-area" cx={x} cy={y} r="10" />
                  <path className="hub-chart__marker" d={hubMarkerPath(style.marker, x, y, 4)} />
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
