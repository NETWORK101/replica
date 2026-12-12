export type HubValueFormat = Intl.NumberFormatOptions

export function formatHubValue(
  value: number | null | undefined,
  format: HubValueFormat = {},
  locale?: string,
) {
  if (value == null || Number.isNaN(value)) return "No data"
  return new Intl.NumberFormat(locale, format).format(value)
}

/** Returns evenly spaced, human-friendly ticks from zero to at least `max`. */
export function hubNiceTicks(max: number, count = 4) {
  if (!(max > 0)) return [0, 1]
  const rough = max / count
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((s) => s >= rough)!
  const ticks: number[] = []

  for (let tick = 0; tick < max + step / 2; tick += step) ticks.push(Number(tick.toPrecision(12)))
  if ((ticks[ticks.length - 1] ?? 0) < max)
    ticks.push(Number((ticks.length * step).toPrecision(12)))
  return ticks
}

export function hubHasValues(values: readonly (number | null)[]) {
  return values.some((value) => value != null && !Number.isNaN(value))
}
