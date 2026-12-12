import { Heading, InlineLink, Stack, Text } from "@primer/react-brand"
import type { Meta, StoryObj } from "@storybook/react-vite"

import { HubSeriesSwatch, hubSeriesStyle } from "@/components/hub-data-viz"

const meta = {
  title: "Hub/Design/Data visualization guide",
  parameters: {
    docs: {
      description: {
        component: "Which chart to use, and the accessibility rules every chart follows.",
      },
    },
  },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const CHOICES = [
  [
    "How do values compare across groups?",
    "Bar chart",
    "Start at zero. Sort bars when order has no meaning.",
  ],
  [
    "How does a total split into parts?",
    "Donut chart",
    "Use five parts or fewer. Group the rest as Other.",
  ],
  [
    "How does each total split, over time?",
    "Stacked bar chart",
    "Put the most important part on the baseline.",
  ],
  ["How did a value change over time?", "Line chart", "Add a target line when there is a goal."],
  ["What is the number right now?", "KPI tile", "Add the change and a sparkline for context."],
  ["How close are we to done?", "Progress meter", "Use when there is a known maximum."],
] as const

const RULES = [
  "A heading and a one-sentence summary of the takeaway name and describe every chart.",
  "A Table view repeats every plotted value in a captioned table.",
  "Each bar, segment, and point is reachable by keyboard. Tab reaches the chart, arrow keys move between marks, Home and End jump to the ends, and Escape hides the tooltip.",
  "Each mark has a label such as “Build outcomes, Oct 6, Failed: 9”. Hover and focus show the same tooltip.",
  "Colour is never the only cue. Series also differ by pattern, marker shape, and line style, and the legend shows all three.",
  "Colours come from Primer data visualization tokens and keep at least 3:1 contrast with the background in light and dark themes.",
  "Charts do not animate. Loading placeholders pulse only when reduced motion is off.",
  "In forced-colours mode, marks use system colours and keep their patterns and shapes.",
  "Numbers use Intl.NumberFormat and tabular figures. KPI changes say Up or Down in words, with an arrow.",
] as const

const card = {
  backgroundColor: "var(--hub-canvas-default)",
  border: "1px solid var(--hub-border-muted)",
  borderRadius: "var(--hub-radius-medium)",
}

export const Guide: Story = {
  render: () => (
    <Stack gap="spacious" padding="none" style={{ maxWidth: "52rem" }}>
      <Stack gap="condensed" padding="none">
        <Heading as="h1" size="4">
          Data visualization
        </Heading>
        <Text as="p">
          Use these components to put charts on dashboard prototypes. They use Primer tokens and
          need no chart library. Find them under Components / Data visualization and see composed
          examples in Hub / Design / Dashboards.
        </Text>
      </Stack>

      <Stack gap="condensed" padding="none">
        <Heading as="h2" size="6">
          Pick a chart for the question
        </Heading>
        <div style={{ overflowX: "auto" }} role="region" aria-label="Chart choices" tabIndex={0}>
          <table className="hub-chart__table">
            <thead>
              <tr>
                <th scope="col" style={{ textAlign: "start" }}>
                  Question
                </th>
                <th scope="col" style={{ textAlign: "start" }}>
                  Chart
                </th>
                <th scope="col" style={{ textAlign: "start" }}>
                  Tip
                </th>
              </tr>
            </thead>
            <tbody>
              {CHOICES.map(([question, chart, tip]) => (
                <tr key={chart}>
                  <th scope="row" style={{ whiteSpace: "normal" }}>
                    {question}
                  </th>
                  <td style={{ textAlign: "start", whiteSpace: "normal" }}>{chart}</td>
                  <td style={{ textAlign: "start", whiteSpace: "normal" }}>{tip}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Text as="p" size="200" variant="muted">
          If no chart answers the question clearly, show a table instead.
        </Text>
      </Stack>

      <Stack gap="condensed" padding="none">
        <Heading as="h2" size="6">
          What every chart does
        </Heading>
        <ul style={{ margin: 0, paddingInlineStart: "1.25rem", display: "grid", gap: "0.5rem" }}>
          {RULES.map((rule) => (
            <li key={rule}>
              <Text size="200">{rule}</Text>
            </li>
          ))}
        </ul>
      </Stack>

      <Stack gap="condensed" padding="normal" style={card}>
        <Heading as="h2" size="6">
          Series order
        </Heading>
        <Text as="p" size="200" variant="muted">
          Series take these styles in order. Pass a hue to a series to give it a meaning, such as
          green for Succeeded; its pattern and marker stay the same.
        </Text>
        <ol
          className="hub-data-viz hub-chart__legend"
          style={{ margin: 0 }}
          aria-label="Series styles in order"
        >
          {Array.from({ length: 6 }, (_, index) => {
            const style = hubSeriesStyle(index)
            return (
              <li key={index} className="hub-chart__legend-item">
                <HubSeriesSwatch style={style} kind="area" />
                <HubSeriesSwatch style={style} kind="line" />
                {`${index + 1}. ${style.hue}, ${style.pattern}, ${style.marker}`}
              </li>
            )
          })}
        </ol>
      </Stack>

      <Stack gap="condensed" padding="none">
        <Heading as="h2" size="6">
          Writing for charts
        </Heading>
        <ul style={{ margin: 0, paddingInlineStart: "1.25rem", display: "grid", gap: "0.5rem" }}>
          <li>
            <Text size="200">Write the summary as the finding, not the chart type.</Text>
          </li>
          <li>
            <Text size="200">Name units in the axis label or the number format.</Text>
          </li>
          <li>
            <Text size="200">Use the same category names in the chart, table, and legend.</Text>
          </li>
        </ul>
      </Stack>

      <Stack gap="condensed" padding="none">
        <Heading as="h2" size="6">
          Credits
        </Heading>
        <Text as="p" size="200">
          Accessibility patterns informed by{" "}
          <InlineLink href="https://github.com/carbon-design-system/carbon-charts">
            Carbon Charts
          </InlineLink>{" "}
          (Apache-2.0) and the{" "}
          <InlineLink href="https://www.w3.org/WAI/tutorials/images/complex/">
            W3C WAI complex images tutorial
          </InlineLink>
          . No code or styles were copied. Colours come from{" "}
          <InlineLink href="https://primer.style/product/primitives/color">
            Primer Primitives
          </InlineLink>
          .
        </Text>
      </Stack>
    </Stack>
  ),
}
