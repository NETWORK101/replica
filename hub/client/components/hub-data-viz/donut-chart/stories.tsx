import type { Meta, StoryObj } from "@storybook/react-vite"

import { buildTriggers } from "@/storybook/fixtures/data-viz"

import { HubDonutChart } from "."

const meta = {
  title: "Components/Data visualization/Donut chart",
  component: HubDonutChart,
  args: {
    title: "Builds by trigger",
    summary: "Pushes start more than half of all builds.",
    categoryLabel: "Trigger",
    centerLabel: "Builds",
    segments: buildTriggers,
  },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: "28rem" }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof HubDonutChart>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const TwoParts: Story = {
  args: {
    title: "Prototypes with a share link",
    summary: "Two in three prototypes have been shared.",
    categoryLabel: "Status",
    centerLabel: "Prototypes",
    segments: [
      { label: "Shared", value: 16 },
      { label: "Not shared", value: 8, hue: "gray" },
    ],
  },
}

export const Empty: Story = {
  args: { summary: undefined, segments: [], emptyMessage: "No builds ran in this period." },
}

export const Loading: Story = {
  args: { loading: true },
}
