# Quality assurance

Not started: QA runs on the first render with real footage and the final narration.

The placeholder draft passed `hyperframes check` (0 errors) and `verify_output.py` (resolution, codecs, duration, caption range). Its captions inherit the rough cut's cue splits, which break mid-sentence; `words_to_srt.py` rebuilds them at sentence and clause breaks from the final narration.

## Checklist for the final cut

- [ ] Every product claim matches footage of the deployed app
- [ ] Simulated or illustrative material is labeled where it appears
- [ ] No sign-in, tokens, account menus, personal data or private repositories in any frame
- [ ] Pactora overdue count is the same number before and after
- [ ] No pull request success is shown unless one really opened on the demo repository
- [ ] Pronunciation of Replica, GitHub and Pactora
- [ ] Captions in sync and clear of active UI; UI text readable at 1080p
- [ ] Narration at -16 LUFS, no clipping, natural pauses kept
- [ ] 1920×1080, H.264/AAC, under 90 s; first and last frames checked
- [ ] Attribution: open-sourced by GitHub Design, enhanced by Agents and Humans
