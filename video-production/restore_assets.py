#!/usr/bin/env python3
"""Restore the exact Replica production handoff using only Python's standard library."""
from pathlib import Path
import hashlib
import io
import zipfile

ROOT = Path(__file__).resolve().parent
PARTS = ROOT / "archive-parts"
EXPECTED_SIZE = 7540470
EXPECTED_SHA256 = "45f4557672ceae9bf0cd7a69f3b351b699102b70d82ddd3c136a489a0c580f04"

def extract_checked(z, target):
    target.mkdir(parents=True, exist_ok=True)
    root = target.resolve()
    for member in z.infolist():
        dest = (root / member.filename).resolve()
        if dest != root and root not in dest.parents:
            raise ValueError(f"Unsafe archive path: {member.filename}")
    z.extractall(root)

def main():
    data = b"".join((PARTS / f"part-{i:02d}.bin").read_bytes() for i in range(9))
    if len(data) != EXPECTED_SIZE or hashlib.sha256(data).hexdigest() != EXPECTED_SHA256:
        raise SystemExit("Archive verification failed; no files extracted.")
    output = ROOT / "restored"
    output.mkdir(exist_ok=True)
    archive = output / "replica-complete-production-handoff.zip"
    archive.write_bytes(data)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        extract_checked(z, output)
    with zipfile.ZipFile(output / "replica-production-assets.zip") as z:
        extract_checked(z, output / "production-assets")
    print(f"Verified and restored all production assets to {output}")

if __name__ == "__main__":
    main()
