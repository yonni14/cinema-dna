#!/usr/bin/env python3
"""Download the posters and director images for the new films.

Reads image_manifest.tsv (one line: <path under public/> TAB <source url>),
converts each image to webp and writes it into cinema-dna-frontend/public/.
Files that already exist are skipped, so re-running is cheap.
"""
import glob
import os
import sys
import time
import urllib.request

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
PUBLIC = os.path.join(ROOT, "cinema-dna-frontend", "public")
MANIFEST_GLOB = os.path.join(ROOT, "image_manifest*.tsv")

MAX_WIDTH = {"posters2": 500, "directors2": 300}
QUALITY = 82
UA = "cinema-dna-image-fetch/1.0 (+https://cinema-dna.pages.dev)"


def fetch(url, tries=4):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=45) as resp:
                return resp.read()
        except Exception as exc:  # noqa: BLE001 - network hiccups, retried below
            last = exc
            time.sleep(1.5 * (i + 1))
    raise last


def main():
    manifests = sorted(glob.glob(MANIFEST_GLOB))
    if not manifests:
        print("no image manifest, nothing to do")
        return 0
    rows = []
    seen = set()
    for path in manifests:
        print(f"reading {os.path.basename(path)}")
        with open(path, encoding="utf-8") as fh:
            for line in fh:
                line = line.rstrip("\n")
                if not line.strip():
                    continue
                dest, _, url = line.partition("\t")
                if dest and url and dest not in seen:
                    seen.add(dest)
                    rows.append((dest, url))

    done = skipped = 0
    failed = []
    for i, (dest, url) in enumerate(rows, 1):
        out = os.path.join(PUBLIC, dest)
        if os.path.exists(out) and os.path.getsize(out) > 1000:
            skipped += 1
            continue
        folder = dest.split("/")[0]
        try:
            raw = fetch(url)
            img = Image.open(__import__("io").BytesIO(raw))
            img = img.convert("RGB")
            limit = MAX_WIDTH.get(folder, 500)
            if img.width > limit:
                img = img.resize((limit, round(img.height * limit / img.width)), Image.LANCZOS)
            os.makedirs(os.path.dirname(out), exist_ok=True)
            img.save(out, "WEBP", quality=QUALITY, method=4)
            done += 1
        except Exception as exc:  # noqa: BLE001 - reported below
            failed.append((dest, repr(exc)))
        if i % 100 == 0:
            print(f"{i}/{len(rows)} new={done} skipped={skipped} failed={len(failed)}", flush=True)

    print(f"rows={len(rows)} new={done} skipped={skipped} failed={len(failed)}")
    for dest, err in failed[:40]:
        print(f"FAILED {dest}: {err}")
    if failed:
        print("failures are listed above; the run still commits what it got")
    return 0


if __name__ == "__main__":
    sys.exit(main())
