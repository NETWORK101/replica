import type { Meta, StoryObj } from "@storybook/react-vite"

import { reviewsByPrototype, sharesByPrototype } from "@/storybook/fixtures/data-viz"

import { HubBarChart } from "."

const meta = {
  title: "Components/Data visualization/Bar chart",
  component: HubBarChart,
  args: {
    title: "Share link views by prototype",
    summary: "Checkout flow drew the most views, about three times Search filters.",
    categoryLabel: "Prototype",
    yAxisLabel: "Views",
    ...sharesByPrototype,
  },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: "48rem" }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof HubBarChart>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const MultipleSeries: Story = {
  args: {
    title: "Review activity by prototype",
    summary: "Checkout flow has the most comments; Settings redesign has the most approvals.",
    yAxisLabel: "Count",
    ...reviewsByPrototype,
  },
}

export const TableView: Story = {
  args: { defaultView: "table" },
}

export const Empty: Story = {
  args: {
    summary: undefined,
    series: [],
    emptyMessage: "No prototypes have been shared yet.",
  },
}

export const Loading: Story = {
  args: { loading: true },
}
