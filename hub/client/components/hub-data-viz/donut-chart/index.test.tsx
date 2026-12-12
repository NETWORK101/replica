import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { HubDonutChart } from "."

const segments = [
  { label: "Push", value: 30 },
  { label: "Manual", value: 10 },
  { label: "Scheduled", value: 0 },
]

describe("HubDonutChart()", () => {
  it("labels each non-zero segment with its value and share", () => {
    render(<HubDonutChart title="Builds by trigger" segments={segments} />)

    expect(screen.getByRole("img", { name: "Builds by trigger, Push: 30 (75%)" })).toBeVisible()
    expect(screen.getByRole("img", { name: "Builds by trigger, Manual: 10 (25%)" })).toBeVisible()
    expect(screen.queryByRole("img", { name: /Scheduled/ })).not.toBeInTheDocument()
  })

  it("lists every segment and the total in the table", () => {
    render(
      <HubDonutChart
        title="Builds by trigger"
        categoryLabel="Trigger"
        segments={segments}
        defaultView="table"
      />,
    )

    const rows = within(screen.getByRole("table")).getAllByRole("row")
    expect(rows.map((row) => row.textContent)).toEqual([
      "TriggerValueShare",
      "Push3075%",
      "Manual1025%",
      "Scheduled00%",
      "Total40100%",
    ])
  })

  it("shows the empty message when every value is zero", () => {
    render(<HubDonutChart title="Builds by trigger" segments={[]} />)

    expect(screen.getByText("No data to show yet.")).toBeVisible()
  })
})
