import type { ComponentPropsWithRef } from "react"

import "../styles.css"

type ItemProps = ComponentPropsWithRef<"div"> & {
  /** Columns out of 12 on wide containers. Narrower containers widen items automatically. */
  span?: 3 | 4 | 6 | 8 | 12
}

/** A 12-column dashboard grid that reflows by container width, not viewport width. */
export function HubDashboardGrid({ className, ...props }: ComponentPropsWithRef<"div">) {
  return <div {...props} className={`hub-dashboard-grid${className ? ` ${className}` : ""}`} />
}

export function HubDashboardGridItem({ span = 6, className, ...props }: ItemProps) {
  return (
    <div
      {...props}
      className={`hub-dashboard-grid__item hub-dashboard-grid__item--span-${span}${className ? ` ${className}` : ""}`}
    />
  )
}
