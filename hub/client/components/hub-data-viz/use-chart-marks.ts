import { useCallback, useRef, useState } from "react"
import type { KeyboardEvent } from "react"

import type { HubDataVizSeriesStyle } from "./palette"

export interface HubChartTooltipRow {
  label: string
  value: string
  style?: HubDataVizSeriesStyle
  kind?: "area" | "line"
}

export interface HubChartTooltipContent {
  heading: string
  rows: readonly HubChartTooltipRow[]
}

export interface HubChartTooltipState {
  key: string
  x: number
  y: number
  content: HubChartTooltipContent
}

interface MarkOptions {
  label: string
  x: number
  y: number
  tooltip: HubChartTooltipContent
}

interface Cell {
  row: number
  col: number
}

type Grid = readonly (readonly boolean[])[]

function firstCell(grid: Grid): Cell | null {
  for (const [row, cells] of grid.entries()) {
    const col = cells.indexOf(true)
    if (col >= 0) return { row, col }
  }
  return null
}

function nearestInRow(cells: readonly boolean[], col: number) {
  for (let offset = 0; offset < cells.length; offset++) {
    if (cells[col - offset]) return col - offset
    if (cells[col + offset]) return col + offset
  }
  return -1
}

function stepInRow(cells: readonly boolean[], col: number, step: 1 | -1) {
  for (let next = col + step; next >= 0 && next < cells.length; next += step) {
    if (cells[next]) return next
  }
  return -1
}

function stepRow(grid: Grid, from: Cell, step: 1 | -1): Cell | null {
  for (let row = from.row + step; row >= 0 && row < grid.length; row += step) {
    const col = nearestInRow(grid[row] ?? [], from.col)
    if (col >= 0) return { row, col }
  }
  return null
}

function nextCell(grid: Grid, from: Cell, key: string, upMovesToNextRow: boolean): Cell | null {
  const cells = grid[from.row] ?? []
  function inRow(col: number) {
    return col >= 0 ? { row: from.row, col } : null
  }

  switch (key) {
    case "ArrowRight":
      return inRow(stepInRow(cells, from.col, 1))
    case "ArrowLeft":
      return inRow(stepInRow(cells, from.col, -1))
    case "ArrowDown":
      return stepRow(grid, from, upMovesToNextRow ? -1 : 1)
    case "ArrowUp":
      return stepRow(grid, from, upMovesToNextRow ? 1 : -1)
    case "Home":
      return inRow(cells.indexOf(true))
    case "End":
      return inRow(cells.lastIndexOf(true))
    default:
      return null
  }
}

const NAVIGATION_KEYS = new Set(["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"])

/**
 * Roving focus for chart marks laid out as rows (series) and columns (categories). Only one mark is
 * in the tab order; arrow keys move between marks, Home and End jump within a row, and Escape
 * dismisses the tooltip. Hover and focus show the same tooltip.
 */
export function useHubChartMarks(
  grid: Grid,
  { upMovesToNextRow = false }: { upMovesToNextRow?: boolean } = {},
) {
  const elements = useRef(new Map<string, SVGElement>())
  const [active, setActive] = useState<Cell | null>(null)
  const [tooltip, setTooltip] = useState<HubChartTooltipState | null>(null)
  const current = active && grid[active.row]?.[active.col] ? active : firstCell(grid)

  const onKey = useCallback(
    (from: Cell, event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setTooltip(null)
        return
      }
      if (!NAVIGATION_KEYS.has(event.key)) return
      event.preventDefault()
      const next = nextCell(grid, from, event.key, upMovesToNextRow)
      if (!next) return
      setActive(next)
      elements.current.get(`${next.row}:${next.col}`)?.focus()
    },
    [grid, upMovesToNextRow],
  )

  function markProps(row: number, col: number, { label, x, y, tooltip: content }: MarkOptions) {
    const key = `${row}:${col}`

    function show() {
      setTooltip({ key, x, y, content })
    }
    function hide() {
      setTooltip((state) => (state?.key === key ? null : state))
    }

    return {
      ref(element: SVGElement | null) {
        if (element) elements.current.set(key, element)
        else elements.current.delete(key)
      },
      role: "img",
      "aria-label": label,
      tabIndex: current?.row === row && current.col === col ? 0 : -1,
      className: "hub-chart__mark",
      onFocus() {
        setActive({ row, col })
        show()
      },
      onBlur: hide,
      onMouseEnter: show,
      onMouseLeave: hide,
      onKeyDown(event: KeyboardEvent) {
        onKey({ row, col }, event)
      },
    }
  }

  return { markProps, tooltip }
}
