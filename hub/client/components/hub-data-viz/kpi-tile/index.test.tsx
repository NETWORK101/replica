import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { HubKpiTile } from "."

describe("HubKpiTile()", () => {
  it("states the change in words and marks bad news when lower is better", () => {
    render(
      <HubKpiTile
        label="Failed builds"
        value={1234}
        change={{ value: 4, comparison: "vs last week", goodDirection: "down" }}
        trend={{ values: [3, 5, 9], label: "Failed builds per week" }}
      />,
    )

    const tile = screen.getByRole("group", { name: "Failed builds" })
    expect(tile).toHaveTextContent("1,234")
    const change = screen.getByText("Up 4 vs last week")
    expect(change.closest("p")).toHaveClass("hub-kpi-tile__change--bad")
    expect(
      screen.getByRole("img", { name: "Failed builds per week: from 3 to 9, low 3, high 9" }),
    ).toBeVisible()
  })

  it("says when there is no data or the value is loading", () => {
    const { rerender } = render(<HubKpiTile label="Reviews" value={null} />)
    expect(screen.getByRole("group", { name: "Reviews" })).toHaveTextContent("No data")

    rerender(<HubKpiTile label="Reviews" value={null} loading />)
    expect(screen.getByRole("status")).toHaveTextContent("Loading Reviews")
  })
})
