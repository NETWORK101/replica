import { parse } from "parse5"
import type { DefaultTreeAdapterMap } from "parse5"

import {
  ensembleBlockElements,
  ensembleContentAttributes,
  ensemblePresentationAttributes,
  ensembleUnrenderedElements,
} from "../constants.ts"
import type {
  EnsembleDocumentFacets,
  EnsembleDocumentTag,
  ReadDocumentFacetsResult,
} from "./types.ts"

type ParentNode = DefaultTreeAdapterMap["parentNode"]
type ChildNode = DefaultTreeAdapterMap["childNode"]
type Element = DefaultTreeAdapterMap["element"]

/**
 * Splits a single HTML document into the four change facets that seat policies govern.
 *
 * The document is parsed by the same algorithm browsers use, so policy sees exactly the tree a
 * preview would render. Any parse error, such as a duplicated attribute, an abruptly closed
 * comment, or an end tag with stray characters, makes the document unparseable: markup that
 * browsers must repair is ambiguous, and policy checks reject it instead of guessing.
 *
 * Each entry is keyed by the path of the element it belongs to, written `path|value`, so moving
 * a class or a sentence to another element counts as a change of that kind.
 */
export function readDocumentFacets(html: string): ReadDocumentFacetsResult {
  const errors: string[] = []
  const document = parse(html, {
    scriptingEnabled: false,
    sourceCodeLocationInfo: true,
    onParseError: (error) => {
      errors.push(`${error.code} at line ${error.startLine}, column ${error.startCol}`)
    },
  })
  if (errors.length) return { ok: false, message: `The document is not well formed: ${errors[0]}.` }

  const facets: EnsembleDocumentFacets = {
    structure: [],
    presentation: [],
    content: [],
    behavior: [],
    tags: [],
    styleSheets: [],
  }
  visitChildren(document, "", 0, facets, /white-space\s*:/i.test(html))
  return { ok: true, facets }
}

function visitChildren(
  parent: ParentNode,
  path: string,
  depth: number,
  facets: EnsembleDocumentFacets,
  preserveWhitespace: boolean,
) {
  let elementIndex = 0
  for (const [index, node] of parent.childNodes.entries()) {
    if (node.nodeName === "#text") {
      visitText(parent, index, path, facets, preserveWhitespace)
    } else {
      visitNode(node, path, depth, facets, preserveWhitespace, () => `${path}/${elementIndex++}`)
    }
  }
}

/**
 * Records visible text. Runs of whitespace render as one space, and whitespace at the edge of a
 * block is not shown, so reformatting is ignored. A space beside inline content is kept: removing
 * it joins two words, which is a content change.
 */
function visitText(
  parent: ParentNode,
  index: number,
  path: string,
  facets: EnsembleDocumentFacets,
  preserveWhitespace: boolean,
) {
  if (isRawTextParent(parent)) return
  let text = (parent.childNodes[index] as { value: string }).value
  if (!preserveWhitespace && !isWhitespaceSensitive(parent)) {
    // Only the whitespace HTML collapses; a non-breaking space is visible.
    text = text.replace(/[\t\n\f\r ]+/g, " ")
    if (isBlockEdge(parent, index, -1)) text = text.replace(/^ /, "")
    if (isBlockEdge(parent, index, 1)) text = text.replace(/ $/, "")
  }
  if (text) facets.content.push(`${path}|${text}`)
}

/** Whether the nearest rendered neighbor in one direction is a block or the edge of one. */
function isBlockEdge(parent: ParentNode, index: number, step: -1 | 1) {
  for (let next = index + step; next >= 0 && next < parent.childNodes.length; next += step) {
    const sibling = parent.childNodes[next]!
    if (sibling.nodeName === "#text") return false
    if (sibling.nodeName === "#comment" || ensembleUnrenderedElements.has(sibling.nodeName)) {
      continue
    }
    return ensembleBlockElements.has(sibling.nodeName)
  }
  // A button sits inline, but it lays out its own label as a block.
  return (
    !("tagName" in parent) ||
    parent.tagName === "button" ||
    ensembleBlockElements.has(parent.tagName)
  )
}

function visitNode(
  node: ChildNode,
  parentPath: string,
  depth: number,
  facets: EnsembleDocumentFacets,
  preserveWhitespace: boolean,
  nextPath: () => string,
) {
  if (node.nodeName === "#documentType") {
    facets.structure.push(`${depth}:<!doctype ${(node as { name: string }).name}>`)
    return
  }
  if (node.nodeName === "#comment") return
  const element = node as Element
  const path = nextPath()
  const attributes: [string, string][] = element.attrs.map((attribute) => [
    attribute.prefix ? `${attribute.prefix}:${attribute.name}` : attribute.name,
    attribute.value,
  ])
  const tag: EnsembleDocumentTag = {
    name: element.tagName,
    attributes,
    explicit: Boolean(element.sourceCodeLocation),
  }
  facets.tags.push(tag)

  const structural: string[] = []
  for (const [name, value] of attributes) {
    if (ensemblePresentationAttributes.has(name)) {
      facets.presentation.push(`${path}|${name}=${value}`)
    } else if (ensembleContentAttributes.has(name)) {
      facets.content.push(`${path}|${name}=${value.replace(/\s+/g, " ").trim()}`)
    } else if (name.startsWith("on")) {
      facets.behavior.push(`${path}|${name}=${value}`)
    } else {
      structural.push(`${name}=${value}`)
    }
  }
  structural.sort()
  facets.structure.push(
    `${depth}:<${element.tagName}${structural.map((entry) => ` ${entry}`).join("")}>`,
  )

  if (element.tagName === "style" || element.tagName === "script") {
    const body = element.childNodes
      .map((child) => (child.nodeName === "#text" ? (child as { value: string }).value : ""))
      .join("")
      .trim()
    if (element.tagName === "style") {
      facets.presentation.push(`${path}|${body}`)
      facets.styleSheets.push(body)
    } else {
      facets.behavior.push(`${path}|${body}`)
    }
    return
  }

  const template = (element as { content?: ParentNode }).content
  visitChildren(element, path, depth + 1, facets, preserveWhitespace)
  if (template) visitChildren(template, `${path}#content`, depth + 1, facets, preserveWhitespace)
}

function isWhitespaceSensitive(parent: ParentNode | null): boolean {
  while (parent && "tagName" in parent) {
    if (["pre", "textarea"].includes(parent.tagName)) return true
    parent = parent.parentNode
  }
  return false
}

function isRawTextParent(parent: ParentNode | null) {
  return (
    parent !== null &&
    "tagName" in parent &&
    (parent.tagName === "style" || parent.tagName === "script")
  )
}
