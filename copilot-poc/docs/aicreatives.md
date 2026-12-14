# AI Creatives connection

Brings a team's design system from the AI Creatives studio into the Copilot workspace. Off unless the Worker has
`AICREATIVES_API` set (the studio API's origin; https, or http on a loopback host for local work). `AICREATIVES_WEB`
is the studio's address for links. When the `AICREATIVES` service binding is set, as it is on the live app, requests for
an https `AICREATIVES_API` go over the binding instead of the public network. A loopback address never uses it.

## What a person does

1. **Settings → Connected apps → AI Creatives** (the preferred, native app): paste a studio API key (read-only is enough). The key is sealed with `TOKEN_KEY` and
   only ever sent to the configured studio origin; redirects are not followed.
2. Pick a project and **Review the kit**. Replica reads `design/aicreatives/copilot/workspace.json` from the project's
   handoff kit and lists lens text, Customize items, memories and page templates, each marked new, already applied,
   changed, duplicate or too long. Nothing is written by a review.
3. Tick what to keep and **Apply**. Lens text goes into one marked block per lens (replaced on a later apply),
   items go to Customize, memories to the chosen repository, templates to the Create page as "Team · AI Creatives".
   Apply re-reads the kit and refuses if it changed since the review. Applying twice changes nothing.
4. When the studio's kit changes, Settings and Create show a notice (checked at most every five minutes).
5. From a built prototype's Share sheet, **Record this build** adds its view-only link to the studio handoff whose
   content hash matches. This needs a key with write scope and a handoff a person saved in the studio.

Disconnecting forgets the key. What was applied stays; team templates can be removed separately.

## Limits

40 Customize items, 12 team templates, 1,500 characters per lens. A view-only preview of an unbuilt team-template
session falls back to a built-in layout.

## Code and tests

`src/aicreatives.ts` (pure: client, validation, review, apply plan), routes `/api/aicreatives/*` and the seat methods
in `src/index.ts`, `public/aicreatives.js`. `node --experimental-strip-types --test tests/aicreatives.test.mjs`.

## Custom app

Connected apps also takes one custom app: an https address that returns a workspace file (format
`aicreatives.replica-workspace`, version 1), with an optional bearer token. It goes through the same review and apply.
It is read only (no build reports), and only one app is connected at a time. The address must be https with a public
host name: no IP addresses, local or internal names, sign-in details or redirects; the file is capped at 512 KB.
