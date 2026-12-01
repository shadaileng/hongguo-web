#!/usr/bin/env python3
"""Stdio JSON-line decode sidecar for the Hongguo Web BFF.

Wraps the vendored `resolve_cli.py --serve` protocol so the Node BFF can spawn
one long-lived process and resolve playback models without shipping a
platform-specific executable. No network listener is opened.
"""

import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from resolve_cli import serve  # noqa: E402


def cache_dir() -> Path:
    configured = os.environ.get("PYTHON_DECODER_CACHE_DIR", "").strip()
    base = Path(configured) if configured else Path(tempfile.gettempdir()) / "hongguo-sdk-playback"
    base.mkdir(parents=True, exist_ok=True)
    return base


def main() -> int:
    if hasattr(sys.stdin, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8")
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    return serve(cache_dir())


if __name__ == "__main__":
    raise SystemExit(main())
