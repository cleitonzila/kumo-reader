"""kumo-vocab-analyze IMAGE [--direction rtl|ltr] [--fake]: print the page JSON."""

import argparse
import json
import sys
from pathlib import Path
from typing import get_args

from .config import VocabConfig
from .detect import FAKE_BALLOON, FakeDetector, InvalidImage
from .engine import load_engine
from .models import Direction
from .pipeline import analyze_page


def main(argv: list[str] | None = None) -> int:
    # Windows pipes and consoles default to a legacy code page that cannot encode Japanese;
    # the app reads the service's output as UTF-8.
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(prog="kumo-vocab-analyze")
    ap.add_argument("image", type=Path)
    ap.add_argument("--direction", choices=get_args(Direction), default="rtl")
    ap.add_argument("--fake", action="store_true", help="no models: one fixed balloon per page")
    args = ap.parse_args(argv)

    engine = load_engine(VocabConfig(), FakeDetector([FAKE_BALLOON]) if args.fake else None)
    try:
        result = analyze_page(args.image.read_bytes(), engine, args.direction)
    except (InvalidImage, OSError) as e:
        print(json.dumps({"error": "invalid_image", "message": str(e)}), file=sys.stderr)
        return 2
    print(json.dumps(result.model_dump(), ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
