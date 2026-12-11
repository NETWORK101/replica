/**
 * The collaboration patterns the splash introduces. Each one is a shape that keeps recurring when
 * humans and agents share the same working state: who leads, who checks, and where the decision
 * sits. They are drawn from Ensemble's lifecycle, not invented for the page.
 */
export type PatternLead = "human" | "agent" | "both"

export interface CollaborationPattern {
  id: string
  name: string
  /** One sentence: what the pattern is. */
  summary: string
  /** Who holds the initiative while the pattern runs. */
  lead: PatternLead
  /** The lifecycle stage where it shows up first. */
  stage: (typeof lifecycle)[number]
}

export const lifecycle = ["Brief", "Run", "Canvas", "Review", "Decide", "Learn"] as const

export const patterns: CollaborationPattern[] = [
  {
    id: "brief-as-contract",
    name: "Brief as contract",
    summary:
      "A human sets intent and acceptance criteria once. Every seat works against the same immutable revision.",
    lead: "human",
    stage: "Brief",
  },
  {
    id: "parallel-proposals",
    name: "Parallel proposals",
    summary:
      "Agents branch from one baseline at the same time and propose. None of them writes over another.",
    lead: "agent",
    stage: "Run",
  },
  {
    id: "shared-canvas",
    name: "Shared canvas",
    summary:
      "Both sides point at the same addressable objects, so a comment, a diff and a rationale land in one place.",
    lead: "both",
    stage: "Canvas",
  },
  {
    id: "advisory-review",
    name: "Advisory review",
    summary:
      "Agents critique through their discipline's lens. Their approvals inform the decision. They never make it.",
    lead: "agent",
    stage: "Review",
  },
  {
    id: "hash-bound-approval",
    name: "Hash-bound approval",
    summary:
      "A human approves one exact version. If the artifact changes, the approval goes stale on its own.",
    lead: "human",
    stage: "Decide",
  },
  {
    id: "signed-learning",
    name: "Signed learning",
    summary:
      "Agents suggest what the team should remember. A human countersigns before it shapes the next run.",
    lead: "both",
    stage: "Learn",
  },
]

/**
 * The order in which pattern cards emerge on the splash, as indexes into `patterns`.
 *
 * TODO(Daniel): this is an editorial choice. Lifecycle order (the default) reads as a process.
 * Alternating human/agent leads reads as a conversation. Leading with "both" puts the shared
 * ground first. Return an array of indexes; anything missing is appended in lifecycle order.
 */
export function emergenceOrder(list: CollaborationPattern[]): number[] {
  return list.map((_, index) => index)
}
