# Guia Técnico de Manutenção — Ledgerly Pro

Anotações rápidas para deploy, build e manutenção do repositório.

---

## 1. Deploy no GitHub Pages

* O projeto é estático e servido diretamente da raiz do repositório (`.nojekyll` presente).
* Após enviar as alterações para a branch principal, o GitHub Pages publica automaticamente em `https://fors4k3r-br.github.io/ledgerly-pro-pages/`.

## 2. Atualização de versão e Service Worker

* Sempre que publicar uma nova versão, incremente o número de `build` e a versão em **`changelog.js`** — o `service-worker.js` usa esse valor para gerar o `CACHE_NAME` e disparar a atualização do PWA.
* Se apenas editar arquivos já existentes, não é preciso mexer no `service-worker.js`.
* Se **criar ou renomear** algum arquivo, adicione/atualize o caminho correspondente na lista `CORE_SHELL` em **`service-worker.js`**.

## 3. Rebuild do CSS (Tailwind)

O `tailwind.config.js` escaneia **`./index.html`** e **`./src/js/**/*.js`**. Sempre que adicionar alguma classe utilitária nova em qualquer um desses arquivos, gere novamente o CSS compilado (`assets/tailwind.css`):

```bash
npm run build:css
```

## 4. Sincronização com Google Drive e Cloudflare Worker

* **No aplicativo:** o acesso fica em **Configurações → Banco de dados → Sincronização**.
* **Google Cloud (OAuth 2.0):**
  * Origem JavaScript autorizada: `https://fors4k3r-br.github.io`
  * Atenção: enquanto o app estiver em **modo de teste** no Google Cloud Console, os tokens de atualização expiram em **7 dias** (exigindo reconectar).
* **Cloudflare Worker (`worker/workers.js`):**
  * Responsável pela troca segura do código OAuth (`authorization_code` → `access_token`).
  * Variáveis de ambiente obrigatórias no Worker:
    * `GOOGLE_CLIENT_ID`
    * `GOOGLE_CLIENT_SECRET`
    * `REDIRECT_URI`

## 5. Atualização da tabela de setores da B3

Para regerar `src/js/portfolio/sectors-data.js` a partir de `tools/acoesb3.xml`:

```bash
python3 tools/gerar-setores.py
```

## 6. Scraper diário de dividendos e JCP

* A atualização do arquivo **`dividendos.json`** é feita pelo scraper em Java (**`src/main/java/Scraper.java`**), configurado via **`config.properties`** e **`pom.xml`**.
* A execução automática ocorre pelo GitHub Actions definido em **`.github/workflows/atualizar.yml`**.