import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { EnsembleMark } from "."

const clock = vi.hoisted(() => ({ cancel: vi.fn(), pause: vi.fn(), play: vi.fn() }))
const library = vi.hoisted(() => ({ load: () => {}, ready: Promise.resolve() }))

vi.mock("animejs", async () => {
  await library.ready
  return { createTimer: () => clock }
})

describe("EnsembleMark", () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubGlobal("matchMedia", () => ({ matches: false }))
    library.ready = new Promise<void>((resolve) => {
      library.load = resolve
    })
  })

  it("stays paused when Pause is pressed before the animation loads", async () => {
    const user = userEvent.setup()
    render(<EnsembleMark />)

    await user.click(screen.getByRole("button", { name: "Pause the Ensemble mark's motion" }))
    await act(async () => {
      library.load()
      await vi.dynamicImportSettled()
    })

    expect(clock.pause).toHaveBeenCalledOnce()
    expect(screen.getByRole("button", { name: "Play the Ensemble mark's motion" })).toBeVisible()

    await user.click(screen.getByRole("button", { name: "Play the Ensemble mark's motion" }))
    expect(clock.play).toHaveBeenCalledOnce()
  })
})
