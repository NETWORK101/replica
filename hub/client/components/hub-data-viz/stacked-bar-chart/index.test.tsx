import { fireEvent, render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { HubStackedBarChart } from "."

const data = {
  title: "Build outcomes",
  categoryLabel: "Week",
  categories: ["W1", "W2"],
  series: [
    { name: "Succeeded", values: [8, 9] },
    { name: "Failed", values: [2, 1] },
  ],
}

describe("HubStackedBarChart()", () => {
  it("adds a total column to the table", () => {
    render(<HubStackedBarChart {...data} defaultView="table" />)

    const rows = within(screen.getByRole("table", { name: "Build outcomes" })).getAllByRole("row")
    expect(rows.map((row) => row.textContent)).toEqual([
      "WeekSucceededFailedTotal",
      "W18210",
      "W29110",
    ])
  })

  it("moves up the stack to the next series with the up arrow", () => {
    render(<HubStackedBarChart {...data} />)

    const bottom = screen.getByRole("img", { name: "Build outcomes, W1, Succeeded: 8" })
    bottom.focus()
    fireEvent.keyDown(bottom, { key: "ArrowUp" })

    expect(screen.getByRole("img", { name: "Build outcomes, W1, Failed: 2" })).toHaveFocus()
  })
})
