"""Balloon text cleanup."""

import unicodedata


def clean_text(lines: list[str]) -> str:
    joined = "".join(lines)
    normalized = unicodedata.normalize("NFKC", joined)
    return "".join(normalized.split())
