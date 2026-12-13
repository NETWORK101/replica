#!/usr/bin/env python3
"""Generate narration with the ElevenLabs API, following the production handoff.

Usage: ELEVENLABS_API_KEY=... ELEVENLABS_VOICE_ID=... elevenlabs_tts.py [out.mp3] [--text FILE]

The key comes only from the environment and is never printed. Each run is a paid API call: run it only
within the approved budget. In a Claude session with the ElevenLabs connector, the connector's speech tool
can be used instead, with no key in the environment.
"""
import json, os, sys
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]

def main():
    args = sys.argv[1:]
    text_file = ROOT / "narration.txt"
    if "--text" in args:
        i = args.index("--text"); text_file = Path(args[i + 1]); del args[i:i + 2]
    out = Path(args[0]) if args else ROOT / "assets/audio/replica-voiceover.mp3"
    voice = quote(os.environ["ELEVENLABS_VOICE_ID"], safe="")
    request = Request(
        f"https://api.elevenlabs.io/v1/text-to-speech/{voice}?output_format=mp3_44100_128",
        data=json.dumps({"text": text_file.read_text(encoding="utf-8").strip(),
                         "model_id": os.environ.get("ELEVENLABS_MODEL_ID", "eleven_multilingual_v2")}).encode(),
        headers={"xi-api-key": os.environ["ELEVENLABS_API_KEY"], "Content-Type": "application/json",
                 "Accept": "audio/mpeg"},
        method="POST")
    with urlopen(request, timeout=90) as response:
        if not response.headers.get_content_type().startswith("audio/"):
            raise RuntimeError("ElevenLabs returned a non-audio response")
        audio = response.read()
    if not audio:
        raise RuntimeError("ElevenLabs returned empty audio")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(audio)
    print(f"Wrote {out} ({len(audio)} bytes)")

if __name__ == "__main__":
    main()
