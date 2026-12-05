# Ledgerly Pro – app Android (Capacitor)

O mesmo código do PWA roda dentro de um app Android. O PWA do GitHub Pages continua funcionando normalmente.

## Gerar o APK
1. No GitHub: aba **Actions** > **Gerar APK Android** > **Run workflow** (workflow em `.github/workflows/android.yml`).
2. Ao terminar (5–10 min), abra a execução e baixe o `.zip` em **Artifacts**. Dentro está o `.apk`.
3. No celular, abra o APK e permita "instalar apps desconhecidos" para o navegador/gerenciador de arquivos.

## Chave de assinatura (faça uma vez, antes de usar de verdade)
Sem chave própria o workflow gera um APK **debug**, e cada build usa uma chave diferente: o Android não deixa atualizar por cima, é preciso desinstalar (e perder os dados locais). Para evitar isso:

1. Em um computador com Java, crie a chave (guarde uma cópia segura FORA do GitHub e não perca as senhas):
   `keytool -genkeypair -v -keystore ledgerly.jks -alias ledgerly -keyalg RSA -keysize 2048 -validity 10000`
2. Converta para texto: `base64 -w0 ledgerly.jks` (macOS: `base64 -i ledgerly.jks`).
3. Em **Settings > Secrets and variables > Actions > New repository secret**, crie:
   - `ANDROID_KEYSTORE_BASE64` = o texto do passo 2
   - `ANDROID_KEYSTORE_PASSWORD` = senha do keystore
   - `ANDROID_KEY_ALIAS` = `ledgerly`
   - `ANDROID_KEY_PASSWORD` = senha da chave
4. Rode o workflow de novo: o APK sai assinado (release) e pode ser atualizado por cima.

## Recursos nativos no APK (sem alterar o PWA)
- **Botão Voltar nativo (`@capacitor/app`):** intercepta o botão/gesto Voltar direto do Android (inclusive sem toque prévio na tela), sem depender de `history.pushState`.
- **Sair fecha o app de verdade (`App.exitApp()`).**
- **Biometria nativa (`@aparajita/capacitor-biometric-auth`):** usa o BiometricPrompt do Android (digital/rosto/bloqueio do aparelho).
- **Downloads e compartilhamento nativos (`@capacitor/filesystem` + `@capacitor/share`):** backups `.lgp`, bancos `.db`, PDFs de notas e relatórios IRPF (`.pdf` / `.xlsx`) abrem o menu nativo de salvar/compartilhar do Android.
- **Auto-bloqueio e privacidade reais (`appStateChange` + `@capacitor/privacy-screen`):** monitora minimização pelo ciclo de vida nativo da Activity e aplica `FLAG_SECURE` quando *"Ocultar tela no seletor de apps"* está ativo.
- **Edge-to-Edge (`SystemBars` do Capacitor 8):** respeita a barra de status e a barra de gestos via `--safe-area-inset-*` e ajusta a cor dos ícones do sistema ao tema ativo.
- **Verificação de atualização do APK:** em Configurações → Versão, *"Verificar atualização"* consulta o `changelog.js` publicado no GitHub Pages e avisa se houver uma versão mais nova.
- **Versionamento automático:** `android.yml` preenche `versionName` e `versionCode` automaticamente com base em `changelog.js` e mantém `allowBackup="false"`.
- **Migração de dados:** os dados do PWA (IndexedDB do navegador) não migram sozinhos para o APK — exporte o backup `.lgp` no PWA e restaure no app.
- **Google Drive no APK:** o Worker (`worker/workers.js`) já aceita a origem `https://localhost`, mas o login OAuth web (GSI) pode ser bloqueado pelo Google em WebViews embutidos — se quiser sincronizar pelo Google Drive dentro do APK, será necessário migrar o login para Chrome Custom Tabs ou plugin OAuth nativo.

## Nome do arquivo e Releases
- O APK sai como `Ledgerly Pro_v<versão>.apk`. O artefato é o zip `Ledgerly Pro_v<versão>.zip`, ou o APK direto se marcar "Artefato como APK direto (sem zip)" ao rodar o workflow.
- "Publicar o APK em Releases" (desmarcado por padrão) cria a Release `v<versão>` com o APK (`Ledgerly_Pro_v<versão>.apk`) e as novidades do `changelog.js`. Só é publicada em build assinado (Secrets do keystore).
- "Release como rascunho" (marcado por padrão): só você enxerga. Para o app oferecer a atualização, a Release precisa estar **publicada** (botão "Publish release" na página da Release, ou rodar com rascunho desmarcado). Rodar de novo na mesma versão substitui o rascunho; numa Release já pública, só troca o APK anexado.

## Atualização pelo próprio app
Em Configurações > Versão, "Verificar atualização" compara a versão com o `changelog.js` do GitHub Pages e procura a Release publicada `v<versão>`. Se existir, a janela mostra **Atualizar agora**: o app baixa o APK (só de github.com / githubusercontent.com), confere tamanho e SHA-256 e abre o instalador do Android, que pede a confirmação. Seus dados são mantidos porque o APK é assinado com a mesma chave.
- Na primeira vez o Android pede a permissão "Instalar apps desconhecidos" para o Ledgerly Pro.
- Só funciona entre APKs assinados com a mesma chave (release). APK de debug não atualiza por cima.
- O APK instalado precisa já conter esta função: a primeira atualização para esta versão é manual.
