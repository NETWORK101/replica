import type { Meta, StoryObj } from "@storybook/react-vite"

import { AgentPatternsSplash } from "./splash"

const meta = {
  title: "Agent patterns/Welcome",
  component: AgentPatternsSplash,
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "The splash page for Agent patterns: why human and agent collaboration patterns are worth collecting, in Ensemble's mark and Agents & Humans' theme.",
      },
    },
  },
} satisfies Meta<typeof AgentPatternsSplash>

export default meta
type Story = StoryObj<typeof meta>

/** Animated splash. Follows the toolbar colour mode; reduced motion shows the resting ribbon. */
export const Welcome: Story = {}
