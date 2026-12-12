import type { Meta, StoryObj } from "@storybook/react-vite"

import { weeklyBuilds, weeklySuccessRate } from "@/storybook/fixtures/data-viz"

import { HubKpiTile } from "."

const meta = {
  title: "Components/Data visualization/KPI tile",
  component: HubKpiTile,
  args: {
    label: "Builds this week",
    value: 60,
    change: { value: 3, comparison: "vs last week" },
    trend: { values: weeklyBuilds, label: "Builds per week, last 8 weeks" },
  },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: "20rem" }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof HubKpiTile>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Percentage: Story = {
  args: {
    label: "Build success rate",
    value: 0.92,
    valueFormat: { style: "percent" },
    change: {
      value: 6,
      comparison: "points vs last week",
      valueFormat: { maximumFractionDigits: 0 },
    },
    trend: { values: weeklySuccessRate, label: "Success rate, last 8 weeks", hue: "green" },
  },
}

export const DownIsGood: Story = {
  args: {
    label: "Median build time",
    value: 4.4,
    valueFormat: { style: "unit", unit: "minute", maximumFractionDigits: 1 },
    change: { value: -0.5, comparison: "vs last week", goodDirection: "down" },
    trend: { values: [6.8, 6.4, 7.1, 5.9, 5.2, 4.8, 4.9, 4.4], label: "Median build time" },
  },
}

export const Regression: Story = {
  args: {
    label: "Failed builds",
    value: 9,
    change: { value: 4, comparison: "vs last week", goodDirection: "down" },
    trend: undefined,
  },
}

export const NoData: Story = {
  args: { value: null, change: undefined, trend: undefined },
}

export const Loading: Story = {
  args: { loading: true },
}
