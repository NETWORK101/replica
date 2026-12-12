import type { Meta, StoryObj } from "@storybook/react-vite"

import { buildOutcomes } from "@/storybook/fixtures/data-viz"

import { HubStackedBarChart } from "."

const meta = {
  title: "Components/Data visualization/Stacked bar chart",
  component: HubStackedBarChart,
  args: {
    title: "Build outcomes per week",
    summary: "Failed builds fell from 9 to 3 a week while total builds grew.",
    categoryLabel: "Week",
    yAxisLabel: "Builds",
    ...buildOutcomes,
  },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: "48rem" }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof HubStackedBarChart>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const TwoParts: Story = {
  args: {
    title: "Succeeded and failed builds",
    summary: "Most builds succeed; failures cluster around Oct 20.",
    series: buildOutcomes.series.slice(0, 2),
  },
}

export const Empty: Story = {
  args: { summary: undefined, series: [], emptyMessage: "No builds ran in this period." },
}

export const Loading: Story = {
  args: { loading: true },
}
