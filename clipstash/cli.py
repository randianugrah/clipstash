"""CLI tipis di atas pipeline.run_job — berguna buat debug tanpa buka browser.
Untuk pemakaian normal pakai: python -m clipstash (buka web UI lokal)."""
from __future__ import annotations

import argparse
import sys

from .pipeline import run_job


def _print_event(stage: str, message: str, data: dict) -> None:
    print(f"[{stage}] {message}")


def main() -> None:
    p = argparse.ArgumentParser(prog="clipstash-cli", description="ClipStash tanpa AI (mode teks)")
    p.add_argument("source", help="Link YouTube/TikTok/Instagram, atau path file video lokal")
    p.add_argument("-n", "--count", type=int, default=5)
    p.add_argument("--keep-source", action="store_true")
    p.add_argument("--watermark", default=None)
    p.add_argument("--no-captions", action="store_true")
    args = p.parse_args()

    try:
        result = run_job(args.source, args.count, args.keep_source, args.watermark,
                          no_captions=args.no_captions, on_event=_print_event)
        print(f"Output: {result['out_dir']}")
    except Exception as e:  # noqa: BLE001
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
