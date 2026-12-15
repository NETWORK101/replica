# Copilot POC: Add a source (design)

Agreed with Daniel in conversation, 2026-12-14. Revised the same day: a source is **a URL and/or a GitHub repository**.

## Intent

On the Create page, **Use a template** only offers the built-in templates. People have their own starting points: a
page on the web, a hosted Storybook story, a GitHub repository. They should be able to point at one from the same
menu and start from it, without learning a second flow.

## Goals

- The **Use a template** menu gains two items under the template list: **Browse all templates** and **Add a source…**.
- **Add a source…** opens one dialog with a GitHub repository (and optional folder), a link, or both. Uploading an
  image file, which exists today, stays in the same dialog.
- Every source becomes one template through the existing Import image path, so the template page, rebuild, undo and
  "start a prototype from this template" work unchanged.
- Sources the app cannot reach get a plain message that says what to do instead.

## Non-goals

- Folders on the person's computer, `localhost`, or anything through the Local agent connector.
- Private repositories. The sign-in has no repository scope today.
- Browsing a whole Storybook and choosing stories.
- Sources that stay connected and refresh.
- Bringing back Figma sign-in or the Figma API import. The decision of 2026-12-12 stands.
- Turning code into a template without a picture. The template build needs a picture or a Figma frame today.

## Anti-goals

- The Worker's browser must never open a private, internal or non-https address, including through a redirect.
- A failed source must never leave a half-made template behind.
- Text read from a repository must never be treated as instructions by Replica; it is only quoted in the brief.

## Approaches considered

| | Approach | Trade-off |
| --- | --- | --- |
| A | One box that detects six source types, each with its own route, including Figma API and local folders | Covers everything; several days; brings back Figma tokens; needs a new connector step |
| B | Sources that stay connected and list their contents live | Best over time; needs a new store and sync; about three times the work of A |
| C | Link only: screenshot and import | A day; no repository |
| **Chosen** | A link gives the picture; a GitHub repository gives the project's context, and the picture too when there is no link. One template per source, on the existing Import image path | About two days; no new Copilot step, no new sign-in scope; public repositories only |

Daniel asked for the most streamlined experience from what exists today, then named the sources: a URL and/or a
GitHub repository, GitHub first. Calls made by Claude, not Daniel: what a repository contributes (below), public
repositories only, and one template per source.

## What each source contributes

| Entered | Picture | Added to the brief |
| --- | --- | --- |
| Link only | Screenshot of the page (or the image itself, for a link ending `.png`, `.jpg`, `.jpeg`) | Nothing |
| Repository only | The first PNG or JPEG in the chosen folder, by name. If there is none, a screenshot of the repository's website, when it has one | Project context |
| Link and repository | Screenshot of the link | Project context |
| Image file | The file | Nothing (unchanged) |

**Project context** is read from GitHub with the person's sign-in: the repository's description, the names of the
files in the chosen folder (at most 60), and the start of the README. It is cleaned of control characters and capped
at 1,800 characters, inside the brief's existing 3,000-character limit.

A `github.com/owner/repo` or `github.com/owner/repo/tree/branch/path` link pasted into the Link box is treated as a
repository, not as a page to screenshot.

## Messages for sources that cannot be used

| Case | What the person is told |
| --- | --- |
| Figma link | Export the frame as a PNG and choose it under File |
| `localhost`, private address, `file:` or a path on disk | Take a screenshot and choose it under File |
| Repository private or missing | Replica only reads public repositories for now |
| Repository with no picture and no website, and no link given | Add a link to a page as well |

## Limits and guards

- https only, default port only, no user name or password in the link.
- Blocked hosts: `localhost`, single-label names, `.local`, `.internal`, IPv4 private, loopback, link-local and
  carrier-grade ranges, every IPv6 literal.
- Every request the browser makes while loading the page, and every redirect hop of an image fetch, passes the same
  check. A repository's website link passes it too.
- One page per import, viewport 1280 × 900, 15 seconds to load.
- Stored image stays under the existing limit (1,500,000 base64 characters).
- 10 source imports an hour per person, counted separately from Copilot asks and from `show_screen` renders.

## Left to the builder

- Markup and CSS details of the dialog, following the existing `sheet` dialogs.
- How the menu separates the two new items from the template list.
