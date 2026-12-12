import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { HubProgressMeter } from "."

describe("HubProgressMeter()", () => {
  it("exposes the value, maximum, and target as a named meter", () => {
    render(<HubProgressMeter label="Screens reviewed" value={18} max={24} target={20} />)

    const meter = screen.getByRole("meter", { name: "Screens reviewed" })
    expect(meter).toHaveAttribute("aria-valuenow", "18")
    expect(meter).toHaveAttribute("aria-valuemax", "24")
    expect(meter).toHaveAttribute("aria-valuetext", "18 of 24 (75%), target 20")
  })
})
