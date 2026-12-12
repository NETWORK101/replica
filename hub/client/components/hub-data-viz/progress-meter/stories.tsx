import type { Meta, StoryObj } from "@storybook/react-vite"

import { HubProgressMeter } from "."

const meta = {
  title: "Components/Data visualization/Progress meter",
  component: HubProgressMeter,
  args: { label: "Screens reviewed", value: 18, max: 24 },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: "24rem" }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof HubProgressMeter>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const WithTarget: Story = {
  args: { label: "Copy approved", value: 9, max: 12, target: 10, hue: "purple" },
}

export const Percentage: Story = {
  args: {
    label: "Storage used",
    value: 0.68,
    max: 1,
    valueFormat: { style: "percent" },
    hue: "teal",
  },
}

export const Loading: Story = {
  args: { loading: true },
}
