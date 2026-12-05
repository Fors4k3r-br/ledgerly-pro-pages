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

// Oculta (ou não) a miniatura do app no seletor de apps SEM bloquear capturas de tela.
// Usa Activity.setRecentsScreenshotEnabled (Android 13+); em versões anteriores retorna false.
export async function nativeSetRecentsHidden(hidden) {
  if (!isNativeApp()) return false;
  try {
    const Screen = plugin('LedgerlyScreen');
    if (!Screen || typeof Screen.setRecentsHidden !== 'function') return false;
    const result = await Screen.setRecentsHidden({ hidden: Boolean(hidden) });
    return Boolean(result && result.supported);
  } catch (err) { console.warn('LedgerlyScreen nativo falhou:', err); }
  return false;
}

// Atualização do APK pelo próprio app (plugin LedgerlyUpdater): baixa da Release, confere o SHA-256 e abre o instalador.
export async function nativeUpdaterCanInstall() {
  if (!isNativeApp()) return false;
  try {
    const Updater = plugin('LedgerlyUpdater');
    const r = await Updater.canInstall();
    return Boolean(r && r.allowed);
  } catch (_) { return false; }
}
export async function nativeUpdaterOpenInstallSettings() {
  if (!isNativeApp()) return false;
  try { await plugin('LedgerlyUpdater').openInstallSettings(); return true; } catch (_) { return false; }
}
export async function nativeUpdaterDownloadAndInstall({ url, sha256 = '', size = 0 }, onProgress) {
  if (!isNativeApp()) throw new Error('Atualização pelo app disponível só no APK.');
  const Updater = plugin('LedgerlyUpdater');
  let handle = null;
  try {
    if (typeof onProgress === 'function') handle = await Updater.addListener('progress', e => onProgress(Number(e && e.percent) || 0));
    return await Updater.downloadAndInstall({ url, sha256, size });
  } finally {
    try { if (handle && handle.remove) await handle.remove(); } catch (_) {}
  }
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

function preserveFileExtension(inputName, defaultName) {
  const clean = sanitizeExportFileName(inputName);
  const dotIdx = defaultName.lastIndexOf('.');
  if (dotIdx <= 0) return clean;
  const ext = defaultName.slice(dotIdx);
  if (clean.toLowerCase().endsWith(ext.toLowerCase())) return clean;
  return `${clean}${ext}`;
}

function attachNativeViewportFit(overlay, box) {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  const sync = () => {
    if (vv) {
      overlay.style.top = `${vv.offsetTop}px`;
      overlay.style.left = `${vv.offsetLeft}px`;
      overlay.style.width = `${vv.width}px`;
      overlay.style.height = `${vv.height}px`;
      overlay.style.bottom = 'auto';
      overlay.style.right = 'auto';
      if (box) box.style.maxHeight = `${Math.max(200, Math.floor(vv.height - 32))}px`;
    } else {
      overlay.style.top = '';
      overlay.style.left = '';
      overlay.style.width = '';
      overlay.style.height = '';
      overlay.style.bottom = '';
      overlay.style.right = '';
      if (box) box.style.maxHeight = '85vh';
    }
  };
  sync();
  if (vv) {
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
  }
  window.addEventListener('resize', sync);
  return () => {
    if (vv) {
      vv.removeEventListener('resize', sync);
      vv.removeEventListener('scroll', sync);
    }
    window.removeEventListener('resize', sync);
  };
}

// Diálogo leve para permitir renomear o arquivo antes de salvar em Downloads/LedgerlyPro/ no APK.
function promptNativeFileName(defaultName, dialogTitle = 'Salvar arquivo') {
  return new Promise(resolve => {
    const ov = document.createElement('div');
    ov.className = 'fixed inset-0 z-[200] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4';
    ov.setAttribute('data-modal-overlay', '1');
    ov.dataset.ledgerlyModal = '1';

    const box = document.createElement('div');
    box.className = 'w-full max-w-sm max-h-[85vh] overflow-y-auto rounded-2xl bg-slate-900 border border-slate-700 p-5 shadow-2xl space-y-3';

    const titleEl = document.createElement('h3');
    titleEl.className = 'text-sm font-bold text-white';
    titleEl.textContent = dialogTitle;

    const hintEl = document.createElement('p');
    hintEl.className = 'text-xs text-slate-400 leading-relaxed';
    hintEl.textContent = 'O arquivo será salvo em Downloads/LedgerlyPro/. Você pode ajustar o nome abaixo:';

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.value = defaultName;
    inp.autocomplete = 'off';
    inp.spellcheck = false;
    inp.className = 'w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white font-mono outline-none focus:border-emerald-500';
    inp.addEventListener('focus', () => {
      setTimeout(() => {
        try { inp.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
      }, 150);
    });

    const row = document.createElement('div');
    row.className = 'flex items-center justify-end gap-2 pt-1';

    let detachViewport = () => {};
    const finish = val => {
      detachViewport();
      ov.remove();
      resolve(val);
    };

    const btnCancel = document.createElement('button');
    btnCancel.type = 'button';
    btnCancel.className = 'px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition';
    btnCancel.textContent = 'Cancelar';
    btnCancel.addEventListener('click', () => finish(null));

    const btnSave = document.createElement('button');
    btnSave.type = 'button';
    btnSave.className = 'px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition';
    btnSave.textContent = 'Salvar';
    btnSave.addEventListener('click', () => {
      const chosen = (inp.value || '').trim();
      finish(chosen ? preserveFileExtension(chosen, defaultName) : defaultName);
    });

    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); btnSave.click(); }
      if (e.key === 'Escape') { e.preventDefault(); finish(null); }
    });

    ov._cancelModal = () => finish(null);
    row.append(btnCancel, btnSave);
    box.append(titleEl, hintEl, inp, row);
    ov.appendChild(box);
    document.body.appendChild(ov);
    detachViewport = attachNativeViewportFit(ov, box);

    setTimeout(() => {
      inp.focus();
      const dot = defaultName.lastIndexOf('.');
      if (dot > 0 && typeof inp.setSelectionRange === 'function') {
        try { inp.setSelectionRange(0, dot); } catch (_) {}
      }
    }, 60);
  });
}

// Salva o arquivo diretamente em Downloads/LedgerlyPro/ via MediaStore.Downloads (plugin nativo LedgerlyDownloads),
// permitindo renomear antes de gravar. Só recorre a CACHE + Share se o plugin nativo não estiver disponível.
export async function nativeSaveOrShareFile(data, fileName, mimeType = 'application/octet-stream', options = {}) {
  if (!isNativeApp()) return { handled: false, cancelled: false, savedPath: '' };

  const defaultSafeName = sanitizeExportFileName(fileName);
  const chosenName = await promptNativeFileName(defaultSafeName, options.dialogTitle || 'Salvar arquivo');
  if (!chosenName) {
    return { handled: true, cancelled: true, savedPath: '' };
  }

  const base64 = await toBase64Payload(data);

  // 1. Gravação direta em Downloads/LedgerlyPro/ via MediaStore.Downloads (sem pedir permissão no Android 10+)
  const LedgerlyDownloads = plugin('LedgerlyDownloads');
  if (LedgerlyDownloads && typeof LedgerlyDownloads.saveToDownloads === 'function') {
    try {
      const saved = await LedgerlyDownloads.saveToDownloads({
        fileName: chosenName,
        data: base64,
        mimeType: mimeType || 'application/octet-stream',
        subDir: 'LedgerlyPro'
      });
      const savedPath = (saved && saved.savedPath) ? saved.savedPath : `Downloads/LedgerlyPro/${chosenName}`;
      return { handled: true, cancelled: false, savedPath };
    } catch (dlErr) {
      console.warn('Falha ao salvar via MediaStore.Downloads; usando fallback de compartilhamento:', dlErr);
    }
  }

  // 2. Fallback: grava em CACHE e abre o menu nativo de salvar/compartilhar
  const Filesystem = plugin('Filesystem');
  const Share = plugin('Share');
  if (!Filesystem || typeof Filesystem.writeFile !== 'function' || !Share || typeof Share.share !== 'function') {
    return { handled: false, cancelled: false, savedPath: '' };
  }

  const written = await Filesystem.writeFile({
    path: `exports/${chosenName}`,
    data: base64,
    directory: 'CACHE',
    recursive: true
  });

  const uri = written && written.uri ? written.uri : '';
  if (!uri) throw new Error('Não foi possível obter o caminho temporário do arquivo.');

  try {
    await Share.share({
      title: chosenName,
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

// Helper unificado de download: no APK Android salva direto em Downloads/LedgerlyPro/ (com opção de renomear); no PWA usa Blob + <a download>.
export async function downloadOrShareFile(data, fileName, mimeType = 'application/octet-stream', options = {}) {
  if (isNativeApp()) {
    const nativeResult = await nativeSaveOrShareFile(data, fileName, mimeType, options);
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

// Abre URL externa no navegador do sistema (Chrome Custom Tabs no Android) para fluxos OAuth.
export async function nativeOpenExternalUrl(url) {
  if (!url) return false;
  if (isNativeApp()) {
    try {
      const Browser = plugin('Browser');
      if (Browser && typeof Browser.open === 'function') {
        await Browser.open({ url });
        return true;
      }
    } catch (err) {
      console.warn('Browser.open nativo falhou, tentando fallback:', err);
    }
  }
  try {
    const win = window.open(url, '_blank', 'noopener,noreferrer');
    return Boolean(win);
  } catch (_) {
    return false;
  }
}

export async function nativeCloseExternalUrl() {
  if (!isNativeApp()) return false;
  try {
    const Browser = plugin('Browser');
    if (Browser && typeof Browser.close === 'function') {
      await Browser.close();
      return true;
    }
  } catch (_) {}
  return false;
}

// Caixa de entrada de deep links (br.com.ledgerly.pro://oauth2redirect?...).
// Um único listener permanente recebe a URL, mesmo se o Android reabrir o app do zero (getLaunchUrl),
// e entrega a quem estiver esperando; se ninguém esperar (app reiniciado), vai para o tratador "sem dono".
const OAUTH_DEFAULT_PREFIX = 'br.com.ledgerly.pro://oauth2redirect';
const oauthWaiters = new Set();
let unclaimedOAuthHandler = null;
let deepLinkInboxStarted = false;
let lastDeepLink = { url: '', at: 0 };

function dispatchDeepLink(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url || !url.startsWith(OAUTH_DEFAULT_PREFIX)) return;
  const now = Date.now();
  if (url === lastDeepLink.url && now - lastDeepLink.at < 5000) return;   // appUrlOpen + getLaunchUrl entregam a mesma URL
  lastDeepLink = { url, at: now };
  for (const waiter of [...oauthWaiters]) {
    let accepted = false;
    try { accepted = url.startsWith(waiter.prefix) && waiter.accept(url); } catch (_) {}
    if (accepted) { waiter.resolve(url); return; }
  }
  if (unclaimedOAuthHandler) {
    try { Promise.resolve(unclaimedOAuthHandler(url)).catch(err => console.warn('Retorno de login sem espera ativa falhou:', err)); } catch (_) {}
  }
}

export function setUnclaimedOAuthHandler(handler) { unclaimedOAuthHandler = typeof handler === 'function' ? handler : null; }

export async function nativeStartDeepLinkInbox() {
  if (deepLinkInboxStarted || !isNativeApp()) return;
  deepLinkInboxStarted = true;
  const App = plugin('App');
  if (!App || typeof App.addListener !== 'function') return;
  try {
    await App.addListener('appUrlOpen', event => {
      dispatchDeepLink(event && event.url);
      nativeCloseExternalUrl().catch(() => {});
    });
  } catch (err) { console.warn('Listener appUrlOpen indisponível:', err); }
  try {
    if (typeof App.getLaunchUrl === 'function') {
      const launch = await App.getLaunchUrl();
      if (launch && launch.url) dispatchDeepLink(launch.url);
    }
  } catch (_) {}
}

// Aguarda o retorno do login. `accept(url)` filtra: URLs que não passam (ex.: state de outra tentativa) são ignoradas.
// A promessa tem .cancel(motivo) para encerrar uma espera antiga quando começa uma nova tentativa.
export function waitForOAuthDeepLink(expectedPrefix = OAUTH_DEFAULT_PREFIX, timeoutMs = 180000, accept = () => true) {
  let waiter = null;
  const promise = new Promise((resolve, reject) => {
    if (!isNativeApp()) { reject(new Error('Retorno nativo de autenticação indisponível neste ambiente.')); return; }
    const timer = setTimeout(() => { oauthWaiters.delete(waiter); reject(new Error('Tempo esgotado aguardando o retorno do login do Google.')); }, timeoutMs);
    waiter = {
      prefix: expectedPrefix,
      accept,
      resolve: url => { clearTimeout(timer); oauthWaiters.delete(waiter); resolve(url); },
      reject: err => { clearTimeout(timer); oauthWaiters.delete(waiter); reject(err); }
    };
    oauthWaiters.add(waiter);
    nativeStartDeepLinkInbox();
  });
  promise.cancel = reason => {
    if (!waiter) return;
    const err = new Error(reason || 'Login substituído por uma nova tentativa.');
    err.cancelled = true;
    waiter.reject(err);
  };
  return promise;
}
