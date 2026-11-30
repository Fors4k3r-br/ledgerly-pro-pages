// Ponte com o app Android (Capacitor). No navegador/PWA tudo aqui é "no-op" e o app usa o
// comportamento web. Os plugins nativos são acessados pelo objeto global window.Capacitor,
// injetado pelo WebView — não há bundler nem import de pacotes npm.

function cap() {
  return typeof window !== 'undefined' ? window.Capacitor : undefined;
}

export function isNativeApp() {
  try { return Boolean(cap() && cap().isNativePlatform && cap().isNativePlatform()); } catch (_) { return false; }
}

function plugin(name) {
  try { return cap().registerPlugin(name); } catch (_) { return null; }
}

// Fecha o app de verdade (finaliza a Activity). Retorna true se a chamada nativa foi feita.
export async function nativeExitApp() {
  if (!isNativeApp()) return false;
  try {
    const App = plugin('App');
    if (App && typeof App.exitApp === 'function') { await App.exitApp(); return true; }
  } catch (err) { console.warn('exitApp nativo falhou:', err); }
  return false;
}

// Biometria nativa (BiometricPrompt do Android), via plugin @aparajita/capacitor-biometric-auth.
export async function nativeBiometryAvailable() {
  if (!isNativeApp()) return false;
  try {
    const Bio = plugin('BiometricAuthNative');
    const r = await Bio.checkBiometry();
    return Boolean(r && r.isAvailable);
  } catch (_) { return false; }
}

// Resolve true se autenticou; false se cancelou/falhou.
export async function nativeBiometricAuthenticate(reason = 'Confirme sua identidade') {
  if (!isNativeApp()) return false;
  try {
    const Bio = plugin('BiometricAuthNative');
    await Bio.checkBiometry(); // o plugin exige ao menos uma consulta antes de authenticate()
    await Bio.authenticate({
      reason,
      cancelTitle: 'Cancelar',
      allowDeviceCredential: true,
      androidTitle: 'Ledgerly Pro',
      androidSubtitle: reason
    });
    return true;
  } catch (err) {
    console.warn('Biometria nativa não concluída:', err && (err.code || err.message || err));
    return false;
  }
}
