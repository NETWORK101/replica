# Prototype integrity rules

A built prototype must never revert to the template wireframe. These rules say how, and every change to how
conversations are saved or shown must keep them. The regression test `tests/prototype-integrity.mjs` checks them.

## What went wrong (2026-12-12)

A built prototype (`copilot/7de6dd8b`) showed the starter wireframe again. Two faults combined:

1. **Lost update on the server.** Each Copilot step (plan, chat, screen) loaded the conversation once, waited for
   Copilot (seconds to a minute), then saved the copy it had loaded. A chat reply that started before Build and
   finished after it saved a copy with no screen, erasing the screen Build had just saved.
2. **"Built" lived only in the browser.** The preview decided "built" from a list in the browser's local storage
   (30 entries, empty in any other browser or after storage is cleared). With the screen gone from the server and
   the conversation missing from the list, the preview showed the template.

The test reproduced it on the old code (3 checks failed) and passes on the fix.

## The rules

1. **Save into the latest copy.** A request that waited on Copilot or another service re-reads the stored
   conversation and adds only what it changed: its new messages and fields. It never writes back the copy it
   loaded before the wait. (`commit()` in `CopilotSeat.fetch`.)
2. **Built work is never removed by an ordinary save.** Once a conversation has a screen, a build time, a pull
   request, a repository, a template, a layout or a linked spec, a save that lacks them keeps the stored values.
   (`KEPT_SESSION_FIELDS` in `saveSession`.) Only a deliberate action may change them, such as a new build
   replacing the screen.
3. **A build is recorded with its screen.** The build time (`builtAt`) is saved in the same write as the screen,
   and only when Copilot returned a valid screen. A failed build never counts as built.
4. **The server decides "built".** The client shows a prototype as built when the server's copy has a screen or a
   build time (`isBuilt()` in `app.js`). The browser's local list is only a fallback for the moment between Build
   finishing and the server copy arriving; it is never the only source.
5. **Never fall back to the template once built.** If a built conversation has no screen to show, the preview shows
   the neutral built starter (`preview.js`), never the template wireframe; Build it again replaces it.
6. **Test before it ships.** Any change to session storage, the Copilot steps or the preview runs
   `node tests/prototype-integrity.mjs` against local dev (it uses a throwaway conversation and deletes it).

## For reviewers

Reject a change that:

- calls `saveSession(session)` after an `await` on Copilot, the container or GitHub without going through
  `commit()` or re-reading the conversation;
- adds a field that marks progress (like `screen` or `pr`) without adding it to `KEPT_SESSION_FIELDS`;
- decides whether a prototype is built from browser storage alone.
