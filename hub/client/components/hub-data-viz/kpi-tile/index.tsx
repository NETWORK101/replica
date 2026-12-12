import { useId } from "react"

import { ArrowDownIcon, ArrowUpIcon, DashIcon } from "@primer/octicons-react"
import { Heading, Text } from "@primer/react-brand"

import { HubVisuallyHidden } from "../../hub-visually-hidden"
import { formatHubValue } from "../format"
import type { HubValueFormat } from "../format"
import type { HubDataVizHue } from "../palette"
import { HubSparkline } from "../sparkline"

import "../styles.css"

export interface HubKpiChange {
  /** Signed difference from the comparison period. */
  value: number
  valueFormat?: HubValueFormat
  /** Completes the sentence, such as "vs last week". */
  comparison: string
  /** Which direction is good news. Colour follows it; the words and arrow always show direction. */
  goodDirection?: "up" | "down" | "neutral"
}

type Props = {
  label: string
  value: number | null
  valueFormat?: HubValueFormat
  locale?: string
  change?: HubKpiChange
  trend?: { values: readonly (number | null)[]; label: string; hue?: HubDataVizHue }
  headingLevel?: 2 | 3 | 4 | 5 | 6
  loading?: boolean
  className?: string
}

/** A single headline figure with its change and an optional sparkline. */
export function HubKpiTile({
  label,
  value,
  valueFormat,
  locale,
  change,
  trend,
  headingLevel = 3,
  loading = false,
  className,
}: Props) {
  const labelId = useId()
  const direction = !change || change.value === 0 ? "flat" : change.value > 0 ? "up" : "down"
  const goodDirection = change?.goodDirection ?? "up"
  const sentiment =
    direction === "flat" || goodDirection === "neutral"
      ? "neutral"
      : direction === goodDirection
        ? "good"
        : "bad"
  const Icon = direction === "up" ? ArrowUpIcon : direction === "down" ? ArrowDownIcon : DashIcon

  return (
    <div
      role="group"
      aria-labelledby={labelId}
      aria-busy={loading || undefined}
      className={`hub-data-viz hub-kpi-tile${className ? ` ${className}` : ""}`}
    >
      <Heading as={`h${headingLevel}`} size="6" id={labelId} className="hub-kpi-tile__label">
        {label}
      </Heading>
      {loading ? (
        <div className="hub-kpi-tile__skeleton">
          <span role="status">
            <HubVisuallyHidden>Loading {label}</HubVisuallyHidden>
          </span>
          <span
            className="hub-chart__skeleton-line hub-kpi-tile__skeleton-value"
            aria-hidden="true"
          />
          <span className="hub-chart__skeleton-line" aria-hidden="true" />
        </div>
      ) : (
        <>
          <div className="hub-kpi-tile__row">
            <p className="hub-kpi-tile__value">
              {value == null ? (
                <>
                  <span aria-hidden="true">–</span>
                  <HubVisuallyHidden>No data</HubVisuallyHidden>
                </>
              ) : (
                formatHubValue(value, valueFormat, locale)
              )}
            </p>
            {trend && value != null ? (
              <HubSparkline
                values={trend.values}
                label={trend.label}
                hue={trend.hue}
                valueFormat={valueFormat}
                locale={locale}
              />
            ) : null}
          </div>
          {change && value != null ? (
            <Text
              as="p"
              size="100"
              className={`hub-kpi-tile__change hub-kpi-tile__change--${sentiment}`}
            >
              <Icon size={16} aria-hidden="true" />
              <span>
                {direction === "flat"
                  ? "No change"
                  : `${direction === "up" ? "Up" : "Down"} ${formatHubValue(Math.abs(change.value), change.valueFormat ?? valueFormat, locale)}`}{" "}
                {change.comparison}
              </span>
            </Text>
          ) : null}
        </>
      )}
    </div>
  )
}
