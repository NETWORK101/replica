# Replica demo implementation handoff

## Start here

Finish the illustrated rough cut as a 16:9, 1080p demo under 90 seconds for the GitHub team. Use real footage of one Pactora session, a conversational ElevenLabs voice, and captions timed to that final audio. Keep the developer in control from brief to GitHub review.

- Application: https://replica.agentsandhumans.ai/copilot/
- Source: [NETWORK101/replica, copilot/poc-demo](https://github.com/NETWORK101/replica/tree/copilot/poc-demo). Last checked commit: `ece2b39d951cc125833c92e4c92e8f81b0868e45`. Verify the deployed UI independently of the branch.
- [Illustrated rough cut](https://chatgpt.com/library?file_id=libfile_fde3_f-4a7b152602088191bb8058ca946fb9c4_6738c273eea48191bfd7ceed15ec90c3&account_id=personal)
- [Production package](https://chatgpt.com/library?file_id=libfile_fde3_f-a089bffeaf2481918e095a0429759ed5_6738c273eea48191bfd7ceed15ec90c3&account_id=personal) with narration, draft captions, shots, and editable render source.
- Status: GitHub connector read access is confirmed. The 70-second rough cut uses still scene cards and temporary synthetic audio. Live footage and ElevenLabs narration are pending. No changes were made to the repository.

## Chrome handoff on the Mac

1. From the [official desktop download page](https://chatgpt.com/download/), follow the Chrome extension link. In desktop Codex, enable the Chrome plugin if available.
2. Open Replica in regular Chrome, in the profile that has the Network101 passkey. Complete GitHub sign-in, native passkey prompts, and any account authorization yourself. Keep capture paused throughout sign-in. There is no need to export passkeys, cookies, or session tokens.
3. Start a new local Codex session. Attach this handoff and the ZIP. Use `@Chrome` or select the tab if offered, then approve the site permission prompt. Ask Codex to confirm it can see the signed-in Replica workspace before recording. If it only sees the sign-in page, check the active Chrome profile and tab.
4. Browser tab control and recording are separate. Use a recording capability available to the desktop session, or press Shift–Command–5 on macOS and select the Chrome window or a region. Capture after sign-in and pause for account menus, sensitive data, or permission prompts. Save the clips locally and give Codex access to their folder if needed.

[OpenAI browser guide](https://help.openai.com/en/articles/20001277-using-the-built-in-browser-in-the-chatgpt-desktop-app)

### Paste into the new Codex session

> Use the attached handoff and production assets. Open my signed-in Replica tab through the Chrome plugin. Capture the Pactora storyboard using sample data and the demo repository. Keep auth screens and secrets out of all footage. Use my locally configured ElevenLabs key and an authorized stock voice for the narration. Replace the rough-cut scene cards with live footage, retime captions, and deliver the finished 1080p MP4, isolated narration, SRT, editable project, and a short capture log. If the demo GitHub App is unconfigured or there is no confirmed demo target, capture existing review evidence or use a labeled card. Never stage a successful PR.

## Storyboard

Time ranges are targets. Retiming follows the final ElevenLabs read.

| Time | Visual and action | What to verify |
|---|---|---|
| 00:00–00:09 | Replica entry or first signed-in workspace. Credit GitHub Design, then Agents and Humans. | Switch from public URL to authenticated workspace with a cut across sign-in. |
| 00:09–00:23 | Select the demo repository and team template. Bring the test GitHub issue and relevant repo context into the brief. Show the first preview. | Use the build’s actual labels and keep the brief, preview, and feedback in one browser workflow. |
| 00:23–00:37 | Show selected lenses and workspace guidance. Show Copilot suggesting a memory, the developer approving it, and the graph linking it to its source. | Use a sample memory. Show hooks only if verified. Keep the current private-memory behavior distinct from team-customized guidance. |
| 00:37–00:58 | Show the Pactora dashboard. In an illustrative team walkthrough, notice the obscured overdue call count. Pin feedback to the relevant spot, ask Copilot to surface the count, and show the revised dashboard. | Capture before and after from one session with sample data. Label illustrative review. Keep the numeric count consistent. |
| 00:58–01:13 | Show the GitHub review handoff. If Create PR is configured and the demo target is confirmed, capture the result with brief, plan, and prototype. | Use a dedicated demo repository and branch. Confirm the PR target before clicking. If unavailable, label the review handoff as documented and adjust the narration to match. |
| 01:13–01:27 | End on GitHub review or on a branded card with the demo URL. | Credit GitHub Design and Agents and Humans. Leave enough time to read the URL. |

## ElevenLabs narration

Use an authorized voice from your ElevenLabs account. Audition the opening with two available stock voices and select a clear conversational read. Check the pronunciation of Replica, GitHub, and Pactora. Use a narrow-scope API key supplied to local Codex through an environment variable or secret manager. Keep keys out of chat, saved scripts, shell history, and logs. Send only the approved narration to ElevenLabs. Voice preference is open, and no paid API call has been made yet.

- Query [List voices](https://elevenlabs.io/docs/api-reference/voices/search) at `GET https://api.elevenlabs.io/v2/voices`. Set `ELEVENLABS_VOICE_ID` to the chosen voice ID.
- Use [Create speech](https://elevenlabs.io/docs/api-reference/text-to-speech/convert/) at `POST /v1/text-to-speech/{voice_id}?output_format=mp3_44100_128` with `xi-api-key`, the narration text, and model `eleven_multilingual_v2` as the starting choice.
- Save the narration below as `narration.txt` and run the following in the local Codex workspace. Use the resulting MP3 as an isolated source track.

```python
import json
import os
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

voice = quote(os.environ["ELEVENLABS_VOICE_ID"], safe="")
request = Request(
    f"https://api.elevenlabs.io/v1/text-to-speech/{voice}?output_format=mp3_44100_128",
    data=json.dumps({
        "text": Path("narration.txt").read_text(encoding="utf-8").strip(),
        "model_id": "eleven_multilingual_v2",
    }).encode("utf-8"),
    headers={
        "xi-api-key": os.environ["ELEVENLABS_API_KEY"],
        "Content-Type": "application/json",
        "Accept": "audio/mpeg",
    },
    method="POST",
)
with urlopen(request, timeout=90) as response:
    if not response.headers.get_content_type().startswith("audio/"):
        raise RuntimeError("ElevenLabs returned a non-audio response")
    audio = response.read()
if not audio:
    raise RuntimeError("ElevenLabs returned empty audio")
Path("replica-voiceover.mp3").write_bytes(audio)
```

## Approved narration

GitHub Design open-sourced Replica, an agentic harness that helps developers turn ideas into interactive prototypes with GitHub Copilot and their team’s design system.

Agents and Humans, an agent-first design system and pattern library, builds on Replica with a collaborative workspace in the browser. Bring in a GitHub issue and repository files, shape the brief with Copilot, and share a prototype for feedback.

Copilot suggests decisions worth remembering. You choose what to save, and the memory graph links decisions to their sources. Customizable lenses, skills, guardrails, and hooks help uphold your team’s design system and accessibility standards and a high bar for engineering craft.

On Pactora, a developer shares a prototype in a walkthrough. A teammate points out that the overdue call count is obscured. She marks it and asks Copilot to make it prominent. Now coordinators can see the count at a glance.

She opens a pull request in her GitHub repository with the brief, plan, and prototype. Her team can see what changed and why, and give feedback where they already review their work.

Replica. Open-sourced by GitHub Design. Enhanced by Agents and Humans. Build interactive prototypes with your team’s design system and templates, track what changes, and iterate faster with team feedback in GitHub.

## Edit and delivery checks

- Edit picture to narration. Use deliberate cursor movement, keep short holds on decisions and results, and cut long generation waits. Use the draft caption text as a starting point and rebuild its timings against the final read.
- Deliver the final MP4, isolated voiceover, SRT, editable composition or reproducible render source, and capture log. In the log identify the running build if known, software branch, voice and model selected, and any illustrative or unavailable shots.
- Use media inspection to confirm 1920×1080, audio and video tracks, and duration under 90 seconds. Watch the finished cut for caption alignment, legible UI, redaction, clean transitions, and factual consistency. If the narration runs long, remove dead air or shorten the read before locking picture.