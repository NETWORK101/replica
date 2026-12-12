import { useCallback, useState } from "react"

/** Measures the chart's container so SVG text keeps its size at every width. */
export function useHubChartWidth(fallback = 560) {
  const [width, setWidth] = useState(fallback)
  const ref = useCallback((element: HTMLDivElement | null) => {
    if (!element) return
    function update() {
      if (element && element.clientWidth > 0) setWidth(Math.round(element.clientWidth))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return [ref, width] as const
}
