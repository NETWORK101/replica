import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { HubLineChart } from "."

describe("HubLineChart()", () => {
  it("labels points with formatted values and lists the threshold in the table", () => {
    render(
      <HubLineChart
        title="Median build time"
        categoryLabel="Week"
        categories={["W1", "W2", "W3"]}
        series={[{ name: "Minutes", values: [6.25, null, 4.5] }]}
        valueFormat={{ maximumFractionDigits: 1 }}
        threshold={{ label: "Target", value: 5 }}
        defaultView="table"
      />,
    )

    const rows = within(screen.getByRole("table", { name: "Median build time" })).getAllByRole(
      "row",
    )
    expect(rows.map((row) => row.textContent)).toEqual([
      "WeekMinutesTarget",
      "W16.35",
      "W2No data5",
      "W34.55",
    ])
  })

  it("renders one focusable point per value", () => {
    render(
      <HubLineChart
        title="Reviewers"
        categories={["W1", "W2", "W3"]}
        series={[{ name: "Reviewers", values: [3, null, 5] }]}
      />,
    )

    expect(screen.getAllByRole("img", { name: /^Reviewers, W/ })).toHaveLength(2)
    expect(screen.getByRole("img", { name: "Reviewers, W3, Reviewers: 5" })).toBeVisible()
  })
})
