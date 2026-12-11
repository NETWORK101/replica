import { useMemo } from "react"

import { EnsembleSeatAvatar } from "@components/ensemble-seat-avatar"
import { PrimerScope } from "@components/primer-scope"

import { emergenceOrder, lifecycle, patterns, type PatternLead } from "./patterns"
import { RibbonHero } from "./ribbon-hero"

import "./styles.css"

const leadLabel: Record<PatternLead, string> = {
  human: "Human leads",
  agent: "Agent leads",
  both: "Shared",
}

const values = [
  {
    title: "Patterns are found, not specified",
    body: "Nobody designs the best handoff between a person and an agent in advance. It shows up when the same kind of decision recurs, and someone notices the shape.",
  },
  {
    title: "Named patterns become shared judgment",
    body: "Once a shape has a name, a team can point at it, argue about it, and reuse it. Agents can be bound to it. That turns one good session into an institutional habit.",
  },
  {
    title: "Governance makes them safe to repeat",
    body: "A pattern is only worth keeping if its boundaries hold. Role limits, approvals tied to a version, and labelled replays keep the speed without hiding who decided.",
  },
]

/** Orders the patterns for the emerge animation, tolerating a partial or out-of-range order. */
function ordered() {
  const order = emergenceOrder(patterns).filter(
    (index, position, all) =>
      Number.isInteger(index) &&
      index >= 0 &&
      index < patterns.length &&
      all.indexOf(index) === position,
  )
  const rest = patterns.map((_, index) => index).filter((index) => !order.includes(index))
  return [...order, ...rest].map((index) => patterns[index]!)
}

/**
 * Splash page for the Agent patterns section of Storybook. It carries Ensemble's ribbon mark and
 * Agents & Humans' editorial theme: wide Archivo display, mono eyebrows, violet for people and green
 * for agents. The content is the argument for collecting collaboration patterns, not a product tour.
 */
export function AgentPatternsSplash() {
  const sequence = useMemo(() => ordered(), [])

  return (
    <main className="ap-splash" aria-labelledby="ap-splash-title">
      <div className="ap-splash__grain" aria-hidden="true" />

      <header className="ap-splash__bar">
        <span className="ap-splash__lockup">
          Replica <span aria-hidden="true">×</span>
          <span className="ap-visually-hidden">and</span> Ensemble
        </span>
        <span className="ap-splash__eyebrow">Storybook · Agent patterns</span>
      </header>

      <section className="ap-hero">
        <div className="ap-hero__copy">
          <p className="ap-splash__eyebrow ap-rise" style={{ "--i": 0 } as React.CSSProperties}>
            Intelligence, in concert
          </p>
          <h1
            id="ap-splash-title"
            className="ap-hero__title ap-rise"
            style={{ "--i": 1 } as React.CSSProperties}
          >
            One band,
            <br />
            <span className="ap-hero__human">two faces.</span>
          </h1>
          <p className="ap-hero__lede ap-rise" style={{ "--i": 2 } as React.CSSProperties}>
            Human and agent work is not a relay. It is a single ribbon that keeps turning over:
            sometimes the person faces the work, sometimes the agent does. These stories collect the
            patterns that appear where it twists.
          </p>
          <ul className="ap-legend ap-rise" style={{ "--i": 3 } as React.CSSProperties}>
            <li>
              <span className="ap-swatch ap-swatch--human" aria-hidden="true" /> Human face: intent,
              judgment, approval
            </li>
            <li>
              <span className="ap-swatch ap-swatch--agent" aria-hidden="true" /> Agent face:
              proposals, critique, recall
            </li>
          </ul>
        </div>
        <div className="ap-hero__art ap-rise" style={{ "--i": 2 } as React.CSSProperties}>
          <RibbonHero />
        </div>
      </section>

      <section className="ap-section" aria-labelledby="ap-value-title">
        <p className="ap-splash__eyebrow">Why collect them</p>
        <h2 id="ap-value-title" className="ap-section__title">
          The value is in what keeps happening.
        </h2>
        <ol className="ap-values">
          {values.map((value, index) => (
            <li
              key={value.title}
              className="ap-value ap-rise"
              style={{ "--i": index + 4 } as React.CSSProperties}
            >
              <span className="ap-value__index" aria-hidden="true">
                0{index + 1}
              </span>
              <h3>{value.title}</h3>
              <p>{value.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="ap-section" aria-labelledby="ap-patterns-title">
        <p className="ap-splash__eyebrow">Six patterns so far</p>
        <h2 id="ap-patterns-title" className="ap-section__title">
          Where the band turns over.
        </h2>
        <ol className="ap-lifecycle" aria-label="Ensemble lifecycle">
          {lifecycle.map((stage) => (
            <li key={stage}>{stage}</li>
          ))}
        </ol>
        <ul className="ap-patterns">
          {sequence.map((pattern, index) => (
            <li
              key={pattern.id}
              className={`ap-pattern ap-pattern--${pattern.lead} ap-emerge`}
              style={{ "--i": index } as React.CSSProperties}
            >
              <div className="ap-pattern__meta">
                <span className="ap-pattern__stage">{pattern.stage}</span>
                <span className={`ap-chip ap-chip--${pattern.lead}`}>
                  {leadLabel[pattern.lead]}
                </span>
              </div>
              <h3>{pattern.name}</h3>
              <p>{pattern.summary}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="ap-section ap-seats" aria-labelledby="ap-seats-title">
        <p className="ap-splash__eyebrow">Who takes part</p>
        <h2 id="ap-seats-title" className="ap-section__title">
          Four seats. Each one can hold a person, an agent, or both.
        </h2>
        <PrimerScope>
          <ul className="ap-seat-row">
            {(
              [
                ["product", "Product", "Intent, scope and success criteria"],
                ["forge", "Forge", "Working baseline, behaviour and tests"],
                ["loom", "Loom", "Layout, hierarchy and visual accessibility"],
                ["echo", "Echo", "Language, clarity and error messages"],
              ] as const
            ).map(([seat, name, role]) => (
              <li key={seat} className="ap-seat">
                <EnsembleSeatAvatar seat={seat} size={40} />
                <div>
                  <strong>{name}</strong>
                  <span>{role}</span>
                </div>
              </li>
            ))}
          </ul>
        </PrimerScope>
      </section>

      <footer className="ap-splash__foot">
        <p>Built on GitHub&rsquo;s Replica design harness. Extended by Agents &amp; Humans.</p>
        <p>An independent experiment. Not an official GitHub project.</p>
      </footer>
    </main>
  )
}
