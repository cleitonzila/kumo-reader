"""Build data/jlpt.tsv from elzup/jlpt-word-list (MIT; derived from tanos.co.uk lists).

Usage: uv run python scripts/build_jlpt_tsv.py
"""

import csv
import io
import urllib.request
from pathlib import Path

SOURCE = "https://raw.githubusercontent.com/elzup/jlpt-word-list/master/src/n{n}.csv"
OUT = Path(__file__).resolve().parent.parent / "data" / "jlpt.tsv"


def main() -> None:
    rows: list[tuple[str, str, str]] = []
    for n in (5, 4, 3, 2, 1):
        with urllib.request.urlopen(SOURCE.format(n=n)) as resp:
            text = resp.read().decode("utf-8")
        for rec in csv.DictReader(io.StringIO(text)):
            word = rec["expression"].strip()
            reading = rec["reading"].strip()
            if word:
                rows.append((word, reading, f"N{n}"))
    OUT.write_text("".join(f"{w}\t{r}\t{lvl}\n" for w, r, lvl in rows), encoding="utf-8")
    print(f"wrote {len(rows)} rows to {OUT}")


if __name__ == "__main__":
    main()
