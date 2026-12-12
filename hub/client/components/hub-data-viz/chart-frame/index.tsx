import { useState } from "react"
import type { ReactNode } from "react"

import { Heading, Text } from "@primer/react-brand"

import { HubSegmentedControl } from "../../hub-segmented-control"
import { HubVisuallyHidden } from "../../hub-visually-hidden"
import { HubSeriesSwatch } from "../marks"
import type { HubDataVizSeriesStyle } from "../palette"

import "../styles.css"

export interface HubChartLegendItem {
  label: string
  style: HubDataVizSeriesStyle
  kind: "area" | "line"
}

export interface HubChartTable {
  columns: readonly string[]
  rows: readonly (readonly string[])[]
}

export type HubChartView = "chart" | "table"

export interface HubChartCommonProps {
  /** The chart's heading. It also names the chart, its marks, and its table. */
  title: string
  /** One sentence with the takeaway, such as "Failures dropped after week 3." */
  summary?: ReactNode
  headingLevel?: 2 | 3 | 4 | 5 | 6
  /** Shows a placeholder while data loads. */
  loading?: boolean
  emptyMessage?: ReactNode
  defaultView?: HubChartView
  className?: string
}

type Props = HubChartCommonProps & {
  id: string
  legend?: readonly HubChartLegendItem[]
  table: HubChartTable
  empty: boolean
  skeleton: "bars" | "line" | "donut"
  children: ReactNode
}

const VIEW_OPTIONS = [
  { label: "Chart", value: "chart" },
  { label: "Table", value: "table" },
] as const

/**
 * Shared chart frame: heading, takeaway, Chart or Table view, and legend. The figure is named by
 * its heading and described by its summary, and the table repeats every plotted value.
 */
export function HubChartFrame({
  id,
  title,
  summary,
  headingLevel = 3,
  legend,
  table,
  loading = false,
  empty,
  emptyMessage = "No data to show yet.",
  defaultView = "chart",
  skeleton,
  className,
  children,
}: Props) {
  const [view, setView] = useState<HubChartView>(defaultView)
  const titleId = `${id}-title`
  const summaryId = `${id}-summary`
  const ready = !loading && !empty

  let body: ReactNode
  if (loading) {
    body = (
      <div className={`hub-chart__skeleton hub-chart__skeleton--${skeleton}`}>
        <span role="status">
          <HubVisuallyHidden>Loading {title}</HubVisuallyHidden>
        </span>
        <span className="hub-chart__skeleton-shape" aria-hidden="true">
          {skeleton === "donut"
            ? null
            : Array.from({ length: 6 }, (_, index) => <span key={index} />)}
        </span>
      </div>
    )
  } else if (empty) {
    body = (
      <div className="hub-chart__empty">
        <Text as="p" size="200" variant="muted">
          {emptyMessage}
        </Text>
      </div>
    )
  } else if (view === "table") {
    body = (
      <div
        className="hub-chart__table-wrap"
        role="region"
        aria-label={`${title} table`}
        tabIndex={0}
      >
        <table className="hub-chart__table">
          <caption>{title}</caption>
          <thead>
            <tr>
              {table.columns.map((column) => (
                <th key={column} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map(([header, ...cells], rowIndex) => (
              <tr key={rowIndex}>
                <th scope="row">{header}</th>
                {cells.map((cell, cellIndex) => (
                  <td key={cellIndex}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  } else {
    body = (
      <>
        {children}
        {legend && legend.length > 0 ? (
          <ul className="hub-chart__legend" aria-label={`${title} legend`}>
            {legend.map((item) => (
              <li key={item.label} className="hub-chart__legend-item">
                <HubSeriesSwatch style={item.style} kind={item.kind} />
                {item.label}
              </li>
            ))}
          </ul>
        ) : null}
      </>
    )
  }

  return (
    <figure
      className={`hub-data-viz hub-chart${className ? ` ${className}` : ""}`}
      aria-labelledby={titleId}
      aria-describedby={summary ? summaryId : undefined}
      aria-busy={loading || undefined}
    >
      <div className="hub-chart__header">
        <div className="hub-chart__heading">
          <Heading as={`h${headingLevel}`} size="6" id={titleId} className="hub-chart__title">
            {title}
          </Heading>
          {summary ? (
            <Text as="p" size="200" variant="muted" id={summaryId} className="hub-chart__summary">
              {summary}
            </Text>
          ) : null}
        </div>
        {ready ? (
          <HubSegmentedControl
            aria-label={`${title} view`}
            size="small"
            options={VIEW_OPTIONS}
            value={view}
            onChange={setView}
          />
        ) : null}
      </div>
      <div className="hub-chart__body">{body}</div>
    </figure>
  )
}
