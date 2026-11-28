"""Generate synthetic manga-like pages with vertical text and furigana.

Usage: uv run python tests/fixtures/gen_pages.py --font /path/to/NotoSansCJKjp-Regular.otf

Font: Noto Sans CJK JP (SIL OFL), not committed. The generated PNGs and expected.json are.
"""

import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
W, H = 1600, 2300
CHAR = 56
COL = 84
RUBY = 24

# Each balloon: (center_x, center_y, columns right-to-left, furigana {column: [(char_index, kana)]})
PAGES = {
    "page_01.png": {
        "balloons": [
            (1250, 450, ["お前はもう", "死んでいる"], {}),
            (700, 500, ["学校へ", "行く"], {0: [(0, "がっこう")]}),
            (350, 1500, ["ご飯を", "食べた"], {}),
        ],
        "lemmas": ["死ぬ", "もう", "学校", "行く", "ご飯", "食べる"],
        "furigana": ["がっこう"],
    },
    "page_02.png": {
        "balloons": [
            (1250, 500, ["明日は", "雨が降る"], {0: [(0, "あした")]}),
            (650, 600, ["友達と", "遊びたい"], {0: [(0, "ともだち")]}),
            (1100, 1600, ["静かな夜"], {}),
            (400, 1700, ["そうだね"], {}),
        ],
        "lemmas": ["明日", "雨", "降る", "友達", "遊ぶ", "静か", "夜"],
        "furigana": ["あした", "ともだち"],
    },
    "page_03.png": {
        "balloons": [
            (1200, 450, ["猫が", "走っている"], {}),
            (600, 550, ["新しい本を", "読んだ"], {0: [(0, "あたら")]}),
            (900, 1650, ["早く帰れ"], {}),
        ],
        "lemmas": ["猫", "走る", "新しい", "本", "読む", "早い", "帰る"],
        "furigana": ["あたら"],
    },
}


def draw_balloon(draw, font, ruby_font, cx, cy, columns, furigana):
    rows = max(len(c) for c in columns)
    text_w = COL * len(columns)
    text_h = CHAR * rows
    pad_x, pad_y = 90, 110
    draw.ellipse(
        (
            cx - text_w / 2 - pad_x,
            cy - text_h / 2 - pad_y,
            cx + text_w / 2 + pad_x,
            cy + text_h / 2 + pad_y,
        ),
        fill="white",
        outline="black",
        width=5,
    )
    right = cx + text_w / 2
    top = cy - text_h / 2
    for ci, column in enumerate(columns):
        x = right - COL * (ci + 1) + (COL - CHAR) / 2
        for ri, ch in enumerate(column):
            draw.text((x, top + ri * CHAR), ch, font=font, fill="black")
        for start, kana in furigana.get(ci, []):
            ry = top + start * CHAR
            for k, ch in enumerate(kana):
                draw.text((x + CHAR + 2, ry + k * RUBY), ch, font=ruby_font, fill="black")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--font", required=True)
    args = ap.parse_args()
    font = ImageFont.truetype(args.font, CHAR)
    ruby_font = ImageFont.truetype(args.font, RUBY)
    expected = {}
    for name, page in PAGES.items():
        img = Image.new("RGB", (W, H), "white")
        draw = ImageDraw.Draw(img)
        # panel borders, like a manga page
        draw.rectangle((40, 40, W - 40, 1100), outline="black", width=6)
        draw.rectangle((40, 1160, W - 40, H - 40), outline="black", width=6)
        for cx, cy, columns, furigana in page["balloons"]:
            draw_balloon(draw, font, ruby_font, cx, cy, columns, furigana)
        img.save(HERE / name, optimize=True)
        expected[name] = {
            "balloons": ["".join(c) for _, _, c, _ in page["balloons"]],
            "lemmas": page["lemmas"],
            "furigana": page["furigana"],
        }
    (HERE / "expected.json").write_text(
        json.dumps(expected, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
