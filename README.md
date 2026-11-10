# X Video Downloader

Extensão para **Google Chrome** e **Microsoft Edge** que adiciona um botão de **download** ao lado de **Salvar** e **Compartilhar** em posts do X (antigo Twitter). Um clique baixa o vídeo na **maior resolução disponível** (MP4).

- ✅ Vídeos e GIFs
- ✅ Posts com vários vídeos (baixa todos)
- ✅ Vídeos dentro de posts citados (quote)
- ✅ Sem servidores de terceiros: usa só os dados do próprio X
- ✅ Manifest V3

## Instalação

### Opção 1: baixar a Release (recomendado)
1. Vá em [**Releases**](../../releases) e baixe o `x-video-downloader-vX.Y.Z.zip` mais recente.
2. Extraia o zip em uma pasta (não apague essa pasta depois).
3. Abra `chrome://extensions` (Chrome) ou `edge://extensions` (Edge).
4. Ative o **Modo do desenvolvedor**.
5. Clique em **Carregar sem compactação** / **Carregar sem pacote** e selecione a pasta extraída.
6. Recarregue a aba do x.com.

### Opção 2: a partir do código
```bash
git clone https://github.com/RobertSS97/x-video-downloader.git
```
Depois siga os passos 3 a 6 acima selecionando a pasta clonada.

## Uso
- Em posts com vídeo aparece uma **seta para baixo** na barra de ações.
- Clique nela: o ícone pisca enquanto baixa, fica **verde** quando o download começa e **vermelho** se der erro (passe o mouse para ver a mensagem).
- Os arquivos são salvos em `Downloads/X Videos/usuario_idDoPost.mp4`. Posts com vários vídeos geram `_1`, `_2`, ...

## Como funciona
| Arquivo | Função |
| --- | --- |
| `src/inject.js` | Roda no contexto da página e lê as respostas da API do X enquanto você navega, guardando as variantes de vídeo de cada post. |
| `src/content.js` | Insere o botão e, ao clicar, escolhe a variante MP4 de maior resolução/bitrate. |
| `src/background.js` | Faz o download via `chrome.downloads`. Se o vídeo ainda não estiver em cache, consulta a API pública de embed (`cdn.syndication.twimg.com`). |

### Permissões
- `downloads`: salvar os vídeos.
- `cdn.syndication.twimg.com` / `video.twimg.com`: buscar os dados e os arquivos de vídeo.

## Desenvolvimento

Gerar o pacote `.zip` localmente (Windows/PowerShell):
```bash
powershell -ExecutionPolicy Bypass -File scripts/build.ps1
```
O arquivo é criado em `dist/`.

### Publicar uma nova versão
1. Atualize `"version"` em `manifest.json` (ex.: `1.1.0`).
2. Faça commit e crie a tag correspondente:
   ```bash
   git tag v1.1.0
   ```
   ```bash
   git push origin main --tags
   ```
3. O GitHub Actions (`.github/workflows/release.yml`) gera o zip e publica a Release automaticamente.

## Limitações
- Vídeos de contas protegidas ou com restrição de idade podem não funcionar pelo método alternativo; nesses casos, abra o post (para a página carregar os dados) e tente de novo.
- O X muda o HTML com frequência; se o botão sumir, os seletores em `src/content.js` podem precisar de ajuste. Abra uma issue!

## Aviso
Projeto não oficial, sem relação com o X Corp. Baixe apenas conteúdo que você tem direito de usar e respeite os direitos autorais dos criadores.

## Licença
[MIT](LICENSE)
