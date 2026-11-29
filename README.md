# Mamedanuki

A CBZ manga and comics reader for macOS, Linux and Windows. For manga in Japanese, it shows the
words of every line of dialogue with their reading and meaning.

The name comes from the mamedanuki (豆狸), a small tanuki from Japanese folklore.

## Download

From the [Releases](../../releases) page:

- macOS (Apple silicon, M1 or newer): download the `.dmg`. The app is not signed, so the first
  time, open it with right-click > Open.
- Linux: download the `.AppImage` (run `chmod +x` on it first) or the `.deb`.
- Windows 10 or 11: download the `-setup.exe`. The app is not signed, so Windows says it protected
  your PC; click "More info" > "Run anyway".

The vocabulary panel needs [uv](https://docs.astral.sh/uv/getting-started/installation/). On macOS
and Linux:

```sh
curl -LsSf https://astral.sh/uv/install.sh | sh
```

On Windows, in PowerShell:

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

Without uv the reader works, and only the panel is off.

The interface is in Brazilian Portuguese for now.

## Vocabulary panel

Press `V` to open it. Each line on the page is split into words, grammar, sound effects and names,
each with its reading, meaning and JLPT level.

- On first use the app downloads its models: about 1.4 GB on a Mac and 2.3 GB on Linux and
  Windows. After that it works offline.
- Each line also gets an English translation, made on your computer.
- Character names are detected from the translation. If one is wrong, tap "Não é nome" (not a
  name).

Text recognition, the dictionary and the translation all run locally, so nothing you read leaves
your machine.

## Build from source

You need Rust, Node.js LTS and pnpm 10. On macOS, also the Xcode Command Line Tools. On Linux,
`libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf`.

```sh
pnpm install
pnpm tauri dev      # runs the app
pnpm tauri build    # builds the installer
```

Tests: `cargo test --workspace`, `pnpm test --run` and, in `vocab-service/`, `uv run pytest`.

## Translation model license

Built with PLaMo. PLaMo 3 Translate 0.8B is made by Preferred Networks and released under the
[PLaMo Community License](https://huggingface.co/pfnet/plamo-3-translate-0.8b-MLX-4bit/blob/main/LICENSE):
free for personal use; commercial use requires registration.
