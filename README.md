# Kumo Reader

Leitor de mangá e quadrinhos em CBZ para macOS, Linux e Windows. Para mangá em japonês, mostra as palavras
de cada fala com leitura e significado.

## Download

Na página de [Releases](../../releases):

- macOS (chip Apple, M1 ou mais novo): baixe o `.dmg`. O app não é assinado, então na primeira
  vez abra com o botão direito > Abrir.
- Linux: baixe o `.AppImage` (rode `chmod +x` antes de abrir) ou o `.deb`.
- Windows 10 ou 11: baixe o `-setup.exe`. O app não é assinado, então o Windows avisa que protegeu
  o computador; clique em "Mais informações" > "Executar assim mesmo".

O painel de vocabulário precisa do [uv](https://docs.astral.sh/uv/getting-started/installation/).
No macOS e no Linux:

```sh
curl -LsSf https://astral.sh/uv/install.sh | sh
```

No Windows, pelo PowerShell:

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

Sem o uv, o leitor funciona e só o painel fica desligado.

## Painel de vocabulário

Aperte `V` para abrir. Cada fala da página aparece dividida em palavras, gramática, onomatopeias e
nomes, com leitura, significado e nível do JLPT.

- Na primeira vez, o app baixa os modelos: cerca de 1,4 GB no Mac e 2,3 GB no Linux e no Windows.
  Depois disso funciona offline.
- Cada fala também vem traduzida para o inglês, no próprio computador.
- Nomes de personagens são detectados pela tradução. Se errar, toque em "Não é nome".

## Rodar a partir do código

Precisa de Rust, Node.js LTS e pnpm 10. No macOS, também das Xcode Command Line Tools. No Linux,
de `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf`.

```sh
pnpm install
pnpm tauri dev      # abre o app
pnpm tauri build    # gera o instalador
```

Testes: `cargo test --workspace`, `pnpm test --run` e, em `vocab-service/`, `uv run pytest`.

## Licença do modelo de tradução

Built with PLaMo. O modelo PLaMo 3 Translate 0.8B é da Preferred Networks e segue a
[PLaMo Community License](https://huggingface.co/pfnet/plamo-3-translate-0.8b-MLX-4bit/blob/main/LICENSE):
uso pessoal gratuito, uso comercial só com registro.
