import type { Meta, StoryObj } from "@storybook/react-vite"

import { buildMinutesByEnvironment, medianBuildMinutes } from "@/storybook/fixtures/data-viz"

import { HubLineChart } from "."

const minutes = { style: "unit", unit: "minute" } as const

const meta = {
  title: "Components/Data visualization/Line chart",
  component: HubLineChart,
  args: {
    title: "Median build time",
    summary: "Build time dropped below the 5 minute target in November.",
    categoryLabel: "Week",
    yAxisLabel: "Minutes",
    valueFormat: { ...minutes, maximumFractionDigits: 1 },
    area: true,
    ...medianBuildMinutes,
  },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: "48rem" }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof HubLineChart>

export default meta
type Story = StoryObj<typeof meta>

export const WithTarget: Story = {}

export const MultipleSeries: Story = {
  args: {
    title: "Build time by environment",
    summary: "All three environments got faster; Production has a gap on Nov 10.",
    area: false,
    threshold: undefined,
    ...buildMinutesByEnvironment,
  },
}

export const Empty: Story = {
  args: {
    summary: undefined,
    series: [],
    threshold: undefined,
    emptyMessage: "No builds have finished yet.",
  },
}

export const Loading: Story = {
  args: { loading: true },
}
