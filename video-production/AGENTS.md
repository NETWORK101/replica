# Working on the Replica demo film

- The deployed app at replica.agentsandhumans.ai/copilot/ is the source of truth for what the film shows. Source code is supporting evidence only.
- All product footage and screenshots come from replica.agentsandhumans.ai, each with a `.source.json` sidecar naming its URL. Never use local builds, upstream Hub frames or mockups as product footage.
- Keep the build's branding from `brand.json`: "Replica × Agents and Humans" with the GitHub mark, and the build's attribution wording. Every slide uses the ASCII Gradient plate from the published Replica Storybook; never hand-draw a field. The on-screen URL is replica.agentsandhumans.ai. Run `npm run brand` after every change.
- Never record sign-in, passkey prompts, account menus, tokens or private repository data. Use sample Pactora data.
- Never stage a successful pull request. Create PR needs a configured GitHub App and a confirmed demo repository and branch.
- Label illustrative or simulated material on screen where it appears: the walkthrough feedback, sample builds and sample hook results.
- ElevenLabs calls cost money. Generate only within the approved budget. Keep keys in the environment and out of files and logs.
- Edit `storyboard.json`, `narration.txt` or `scripts/render/build_composition.py`, then rebuild. Don't hand-edit the generated `index.html` or `compositions/`.
- Run `npm run check` after every rebuild, look at snapshots, and record departures from the storyboard in `reports/capture-log.md`.
- Don't publish, share or deploy anything without Daniel's authorization.
