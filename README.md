# Kumo Reader

Leitor de quadrinhos e mangás em CBZ para macOS e Linux, gratuito, com um painel de vocabulário
para quem lê mangá em japonês.

## Instalação

Baixe a versão mais recente na página de [Releases](../../releases):

- **macOS (Apple Silicon):** o `.dmg`. O app não é assinado pela Apple, então na primeira vez abra
  pelo Finder com o botão direito > Abrir (ou rode `xattr -dr com.apple.quarantine "/Applications/Kumo Reader.app"`).
- **Linux:** o `.AppImage` (dê permissão de execução com `chmod +x`) ou o `.deb`.

O painel de vocabulário precisa do [uv](https://docs.astral.sh/uv/getting-started/installation/)
(`curl -LsSf https://astral.sh/uv/install.sh | sh`). Sem ele, o leitor funciona normalmente e o
painel avisa que falta o uv.

## Requisitos de build

- Rust estável (`rustup`), Node.js LTS e pnpm 10.
- macOS: Xcode Command Line Tools.
- Linux: `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf`.

## Comandos

| Comando | O que faz |
|---|---|
| `pnpm install` | instala as dependências JS |
| `pnpm tauri dev` | abre o aplicativo em modo de desenvolvimento |
| `cargo test --workspace` | testes do núcleo e do adaptador |
| `pnpm test --run` | testes da interface |
| `pnpm lint && pnpm typecheck` | lint e tipos |
| `pnpm tauri build` | gera os pacotes da plataforma atual |

## Vocabulário e tradução

Com a tecla `V`, o leitor abre um painel com as falas da página. Cada fala mostra todos os seus
pedaços na ordem do texto (palavras, gramática, onomatopeias e nomes), com leitura, significado e
nível do JLPT, e dá para ocultar níveis e tipos. O serviço local em [`vocab-service/`](vocab-service/)
faz o reconhecimento do texto e precisa do [uv](https://docs.astral.sh/uv/) instalado; na primeira vez
ele baixa os modelos (cerca de 1,4 GB) e depois funciona sem internet.

Em Macs com Apple Silicon, cada fala também ganha uma tradução para o inglês, feita no próprio
computador com o PLaMo 3 Translate 0.8B. O texto dos balões nunca sai da máquina.

Nomes de personagens que nenhum dicionário conhece (como ふにふら) aparecem como um pedaço só: o
app os reconhece pela tradução e marca "detectado", com um botão "Não é nome" para desfazer. Também
dá para marcar um nome à mão, tocando no primeiro e no último pedaço da fala. A lista de nomes vale
para todos os livros.

Built with PLaMo. O modelo de tradução é da Preferred Networks e segue a
[PLaMo Community License](https://huggingface.co/pfnet/plamo-3-translate-0.8b-MLX-4bit/blob/main/LICENSE):
uso pessoal gratuito; uso comercial exige registro com a Preferred Networks.
