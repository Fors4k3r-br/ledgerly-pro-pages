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
  try {
    if (!isNativeApp()) return null;
    const c = cap();
    if (!c) return null;
    // Sem bundler, os plugins compilados no APK ficam expostos diretamente em window.Capacitor.Plugins.
    if (c.Plugins && c.Plugins[name]) return c.Plugins[name];
    if (typeof c.registerPlugin === 'function') return c.registerPlugin(name);
    return null;
  } catch (_) {
    return null;
  }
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

// Intercepta o botão/gesto Voltar nativo do Android antes do WebView (inclusive sem toque prévio na tela).
export function nativeAddBackButtonListener(handler) {
  if (!isNativeApp() || typeof handler !== 'function') return null;
  try {
    const App = plugin('App');
    if (App && typeof App.addListener === 'function') {
      return App.addListener('backButton', event => {
        try { handler(event || {}); } catch (err) { console.error('Erro no handler backButton nativo:', err); }
      });
    }
  } catch (err) { console.warn('Listener backButton nativo falhou:', err); }
  return null;
}

// Monitora entrada/saída de segundo plano pelo ciclo de vida nativo da Activity (mais confiável que visibilitychange no WebView).
export function nativeAddAppStateListener(handler) {
  if (!isNativeApp() || typeof handler !== 'function') return null;
  try {
    const App = plugin('App');
    if (App && typeof App.addListener === 'function') {
      return App.addListener('appStateChange', state => {
        try { handler(Boolean(state && state.isActive)); } catch (err) { console.error('Erro no handler appStateChange nativo:', err); }
      });
    }
  } catch (err) { console.warn('Listener appStateChange nativo falhou:', err); }
  return null;
}

// Proteção nativa da tela (FLAG_SECURE no Android) para ocultar valores no seletor de apps e bloquear capturas.
export async function nativeSetPrivacyScreen(enabled) {
  if (!isNativeApp()) return false;
  try {
    const PrivacyScreen = plugin('PrivacyScreen');
    if (!PrivacyScreen) return false;
    if (enabled && typeof PrivacyScreen.enable === 'function') {
      await PrivacyScreen.enable({
        android: { dimBackground: true, privacyModeOnActivityHidden: 'dim' }
      });
      return true;
    }
    if (!enabled && typeof PrivacyScreen.disable === 'function') {
      await PrivacyScreen.disable();
      return true;
    }
  } catch (err) { console.warn('PrivacyScreen nativo falhou:', err); }
  return false;
}

// Ajusta o contraste dos ícones da barra de status/navegação do Android (plugin SystemBars do Capacitor 8).
export async function nativeSetSystemBarStyle(theme) {
  if (!isNativeApp()) return false;
  try {
    const SystemBars = plugin('SystemBars');
    if (!SystemBars || typeof SystemBars.setStyle !== 'function') return false;
    await SystemBars.setStyle({ style: theme === 'light' ? 'LIGHT' : 'DARK' });
    return true;
  } catch (err) { console.warn('SystemBars nativo falhou:', err); }
  return false;
}

// Biometria nativa (BiometricPrompt do Android), via plugin @aparajita/capacitor-biometric-auth.
export async function nativeBiometryAvailable() {
  if (!isNativeApp()) return false;
  try {
    const Bio = plugin('BiometricAuthNative');
    if (!Bio || typeof Bio.checkBiometry !== 'function') return false;
    const r = await Bio.checkBiometry();
    return Boolean(r && r.isAvailable);
  } catch (_) { return false; }
}

// Resolve true se autenticou; false se cancelou/falhou.
export async function nativeBiometricAuthenticate(reason = 'Confirme sua identidade') {
  if (!isNativeApp()) return false;
  try {
    const Bio = plugin('BiometricAuthNative');
    const authFn = Bio && (
      typeof Bio.internalAuthenticate === 'function'
        ? Bio.internalAuthenticate.bind(Bio)
        : (typeof Bio.authenticate === 'function' ? Bio.authenticate.bind(Bio) : null)
    );
    if (!authFn) return false;
    if (typeof Bio.checkBiometry === 'function') {
      await Bio.checkBiometry(); // o plugin exige ao menos uma consulta antes de autenticar
    }
    // No Android BiometricPrompt, cancelTitle (negative button) não pode ser enviado junto com allowDeviceCredential: true.
    await authFn({
      reason,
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

async function toBase64Payload(data) {
  let bytes;
  if (data instanceof Uint8Array) {
    bytes = data;
  } else if (data instanceof ArrayBuffer) {
    bytes = new Uint8Array(data);
  } else if (typeof Blob !== 'undefined' && data instanceof Blob) {
    bytes = new Uint8Array(await data.arrayBuffer());
  } else {
    throw new Error('Formato de arquivo inválido para exportação.');
  }

  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function sanitizeExportFileName(fileName) {
  const clean = String(fileName || 'arquivo').replace(/[\\/:*?"<>|]+/g, '_').replace(/^\.+/, '').trim();
  return clean || 'arquivo';
}

// Salva o arquivo diretamente em Documentos/LedgerlyPro/ no Android (Scoped Storage, sem abrir Compartilhar).
// Só recorre a CACHE + Share caso a gravação direta em DOCUMENTS falhe no aparelho.
export async function nativeSaveOrShareFile(data, fileName, options = {}) {
  if (!isNativeApp()) return { handled: false, cancelled: false, savedPath: '' };
  const Filesystem = plugin('Filesystem');
  if (!Filesystem || typeof Filesystem.writeFile !== 'function') {
    return { handled: false, cancelled: false, savedPath: '' };
  }

  const safeName = sanitizeExportFileName(fileName);
  const base64 = await toBase64Payload(data);

  // 1. Gravação direta na pasta pública Documentos/LedgerlyPro/
  try {
    const relPath = `LedgerlyPro/${safeName}`;
    await Filesystem.writeFile({
      path: relPath,
      data: base64,
      directory: 'DOCUMENTS',
      recursive: true
    });
    return { handled: true, cancelled: false, savedPath: `Documentos/${relPath}` };
  } catch (docErr) {
    console.warn('Falha ao salvar direto em Documentos/LedgerlyPro; usando fallback de compartilhamento:', docErr);
  }

  // 2. Fallback: grava em CACHE e abre o menu nativo de salvar/compartilhar
  const Share = plugin('Share');
  if (!Share || typeof Share.share !== 'function') {
    return { handled: false, cancelled: false, savedPath: '' };
  }

  const written = await Filesystem.writeFile({
    path: `exports/${safeName}`,
    data: base64,
    directory: 'CACHE',
    recursive: true
  });

  const uri = written && written.uri ? written.uri : '';
  if (!uri) throw new Error('Não foi possível obter o caminho temporário do arquivo.');

  try {
    await Share.share({
      title: safeName,
      files: [uri],
      dialogTitle: options.dialogTitle || 'Salvar ou compartilhar arquivo'
    });
    return { handled: true, cancelled: false, savedPath: '' };
  } catch (err) {
    const msg = String(err && (err.message || err) || '').toLowerCase();
    if (msg.includes('cancel') || msg.includes('abort')) {
      return { handled: true, cancelled: true, savedPath: '' };
    }
    throw err;
  }
}

// Helper unificado de download: no APK Android salva direto em Documentos/LedgerlyPro/ (com fallback Share); no PWA usa Blob + <a download>.
export async function downloadOrShareFile(data, fileName, mimeType = 'application/octet-stream', options = {}) {
  if (isNativeApp()) {
    const nativeResult = await nativeSaveOrShareFile(data, fileName, options);
    if (nativeResult.handled) {
      return { native: true, cancelled: nativeResult.cancelled, savedPath: nativeResult.savedPath || '' };
    }
  }

  const blob = (typeof Blob !== 'undefined' && data instanceof Blob)
    ? data
    : new Blob([data], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = sanitizeExportFileName(fileName);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return { native: false, cancelled: false };
}
