# Ledgerly Pro – app Android (Capacitor)

O mesmo código do PWA roda dentro de um app Android. O PWA do GitHub Pages continua funcionando normalmente.

## Gerar o APK
1. No GitHub: aba **Actions** > **Gerar APK Android** > **Run workflow**.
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

## Diferenças do app nativo
- **Sair** fecha o app de verdade (`App.exitApp()`).
- **Biometria** usa o BiometricPrompt do Android (impressão digital/rosto/bloqueio do aparelho).
- Sem service worker: o app é atualizado instalando um APK novo (versão vem do `changelog.js`).
- `allowBackup` desativado: os dados do app não vão para o backup do Google.
- Os dados do PWA (IndexedDB do navegador) NÃO migram sozinhos: exporte o backup `.lgp` no PWA e restaure no app.
