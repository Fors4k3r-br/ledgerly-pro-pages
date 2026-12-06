// Controle de versão, novidades do changelog, registro do Service Worker e tratamento global de erros.

import { isNativeApp, nativeUpdaterCanInstall, nativeUpdaterDownloadAndInstall, nativeUpdaterOpenInstallSettings } from '../native/native-bridge.js';
import { CHANGELOG_REMOTE_URL, DIVIDENDOS_REMOTE_URL, RELEASES_API_URL} from '../native/native-config.js';
import { isLocalEmpty } from '../sync/google-drive.js';
import { ledgerlyModal, showToast, toggleSideMenu } from '../ui/navigation.js';

// ===== VERSÃO E NOVIDADES =====
const APP_INFO = globalThis.LEDGERLY_CHANGELOG || { version: '0.0.0', build: 0, entries: [] };
const SEEN_VERSION_KEY = 'ledgerly_seen_version';
let pendingWorker = null;
const ABOUT_DEFAULT_STATUS = 'Toque em “Verificar atualização” para procurar novidades.';
let forcedRemote = null;      // versão nova publicada que o service worker não entregou (atualização forçada)
let lastRemoteCheck = 0;
function cmpVer(a, b) {
  const p = s => String(s || '0').split('.').map(n => parseInt(n, 10) || 0), x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1; }
  return 0;
}
function fmtChangelogDate(iso) { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; }
function newerEntries(entries, than) { return (entries || []).filter(e => cmpVer(e.version, than) > 0).sort((a, b) => cmpVer(b.version, a.version)); }
function changelogText(entries) {
  return entries.map(e => `Versão ${e.version}${e.date ? ' · ' + fmtChangelogDate(e.date) : ''}\n` + (e.notes || []).map(n => '• ' + n).join('\n')).join('\n\n');
}
// Pergunta ao service worker em espera quais são as novidades da versão que ele traz
function askWorkerInfo(worker) {
  return new Promise(resolve => {
    const sw = navigator.serviceWorker;
    if (!sw || !worker) return resolve(null);
    let timer;
    const done = v => { sw.removeEventListener('message', onMsg); clearTimeout(timer); resolve(v); };
    const onMsg = e => { if (e.data && e.data.type === 'INFO') done(e.data); };
    timer = setTimeout(() => done(null), 1500);
    sw.addEventListener('message', onMsg);
    try { worker.postMessage({ type: 'GET_INFO' }); } catch (_) { done(null); }
  });
}
function setPendingUpdate(worker) {
  pendingWorker = worker;
  const installBanner = document.getElementById('installBanner');
  if (installBanner) installBanner.classList.add('hidden');
  const banner = document.getElementById('updateBanner'), btn = document.getElementById('updateBtn');
  if (banner) banner.classList.remove('hidden');
  if (btn) btn.onclick = () => showUpdateDialog();
  renderAbout();
}
// Recarrega do zero: remove service worker e caches do app (os dados locais não são tocados).
async function hardRefreshApp() {
  try { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map(r => r.unregister())); } catch (_) {}
  try {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('ledgerly-pwa-') || k.startsWith('investsql-pwa-')).map(k => caches.delete(k)));
  } catch (_) {}
  location.reload();
}
export async function showUpdateDialog() {
  if (!pendingWorker && !forcedRemote) return;
  let entries, newV;
  if (pendingWorker) {
    const info = await askWorkerInfo(pendingWorker);
    entries = info ? newerEntries(info.entries, APP_INFO.version) : [];
    newV = info && info.version;
  } else {
    entries = newerEntries(forcedRemote.entries, APP_INFO.version);
    newV = forcedRemote.version;
  }
  const r = await ledgerlyModal({ title: newV ? `Nova versão ${newV}` : 'Nova versão disponível',
    message: entries.length ? changelogText(entries) : 'Há uma nova versão disponível com melhorias e correções.',
    buttons: [{ label: 'Atualizar agora', value: 'now', primary: true }, { label: 'Depois', value: 'later' }] });
  if (r.value === 'now') {
    try { if (newV) localStorage.setItem(SEEN_VERSION_KEY, newV); } catch (_) {}   // já leu as novidades: não repete após reiniciar
    if (pendingWorker) pendingWorker.postMessage({ type: 'SKIP_WAITING' });
    else await hardRefreshApp();
  } else { const b = document.getElementById('updateBanner'); if (b) b.classList.add('hidden'); }
}
// Primeira abertura depois de uma atualização: mostra "O que há de novo" uma única vez
export async function maybeShowWhatsNew() {
  let seen = null; try { seen = localStorage.getItem(SEEN_VERSION_KEY); } catch (_) {}
  if (seen === APP_INFO.version) return;
  const mark = () => { try { localStorage.setItem(SEEN_VERSION_KEY, APP_INFO.version); } catch (_) {} };
  const entries = newerEntries(APP_INFO.entries, seen || '0.0.0');
  if (!entries.length || (!seen && isLocalEmpty())) { mark(); return; }   // instalação nova: nada a contar
  const lock = document.getElementById('lockScreen');
  if (lock && !lock.classList.contains('hidden')) { setTimeout(maybeShowWhatsNew, 1500); return; }   // espera o desbloqueio
  await ledgerlyModal({ title: `O que há de novo · ${APP_INFO.version}`, message: changelogText(entries), buttons: [{ label: 'Entendi', value: 'ok', primary: true }] });
  mark();
}
function resolveRemoteChangelogUrl() {
  if (CHANGELOG_REMOTE_URL) return CHANGELOG_REMOTE_URL;
  if (DIVIDENDOS_REMOTE_URL) {
    return DIVIDENDOS_REMOTE_URL.replace(/\/dividendos\.json(?:\?.*)?$/i, '/changelog.js');
  }
  return '';
}

function unescapeJsSingleString(raw) {
  return String(raw || '')
    .replace(/\\'/g, "'")
    .replace(/\\"/g, '"')
    .replace(/\\n/g, '\n')
    .replace(/\\\\/g, '\\');
}

// Lê version, build e as entradas mais recentes do changelog.js remoto sem usar eval/Function (CSP estrita).
export function parseRemoteChangelogJs(source) {
  const txt = String(source || '');
  const verMatch = txt.match(/version\s*:\s*'([^']+)'/);
  const buildMatch = txt.match(/build\s*:\s*(\d+)/);
  if (!verMatch && !buildMatch) return null;

  const entries = [];
  const entryRe = /\{\s*version\s*:\s*'([^']+)'\s*,\s*date\s*:\s*'([^']*)'\s*,\s*notes\s*:\s*\[([\s\S]*?)\]\s*\}/g;
  let m;
  while ((m = entryRe.exec(txt)) !== null && entries.length < 15) {
    const notes = [];
    const noteRe = /'((?:\\.|[^'\\])*)'/g;
    let nm;
    while ((nm = noteRe.exec(m[3])) !== null) {
      notes.push(unescapeJsSingleString(nm[1]));
    }
    entries.push({ version: m[1], date: m[2], notes });
  }

  return {
    version: verMatch ? verMatch[1] : '0.0.0',
    build: buildMatch ? Number(buildMatch[1]) : 0,
    entries
  };
}

// Procura, na última Release publicada, o APK da versão informada. Rascunhos não aparecem na API pública.
async function findReleaseApk(version) {
  if (!RELEASES_API_URL) return null;
  try {
    const resp = await fetch(RELEASES_API_URL, { cache: 'no-store', headers: { Accept: 'application/vnd.github+json' } });
    if (!resp.ok) return null;
    const rel = await resp.json();
    if (!rel || rel.draft || rel.prerelease || rel.tag_name !== `v${version}`) return null;
    const asset = (rel.assets || []).find(a => /\.apk$/i.test(a.name || '') && a.browser_download_url);
    if (!asset) return null;
    return { url: asset.browser_download_url, sha256: String(asset.digest || '').replace(/^sha256:/i, ''), size: Number(asset.size) || 0, name: asset.name };
  } catch (_) { return null; }
}

async function startNativeApkUpdate(release, statusEl) {
  if (!(await nativeUpdaterCanInstall())) {
    const r = await ledgerlyModal({
      title: 'Permitir instalação',
      message: 'Para instalar a atualização, o Android precisa da sua permissão para o Ledgerly Pro instalar aplicativos. Depois de permitir, volte ao app e toque em Atualizar agora.',
      buttons: [{ label: 'Abrir configurações', value: 'open', primary: true }, { label: 'Agora não', value: 'later' }]
    });
    if (r.value === 'open') await nativeUpdaterOpenInstallSettings();
    return;
  }
  const setStatus = text => { if (statusEl) statusEl.textContent = text; };
  setStatus('Baixando atualização… 0%');
  showToast('Baixando atualização…', 'info');
  try {
    await nativeUpdaterDownloadAndInstall(release, pct => setStatus(`Baixando atualização… ${pct}%`));
    setStatus('Download concluído. Confirme a instalação na tela do Android.');
  } catch (err) {
    console.warn('Falha na atualização pelo app:', err);
    setStatus('Não foi possível atualizar agora.');
    showToast('Não foi possível atualizar: ' + ((err && err.message) || 'erro desconhecido'), 'error');
  }
}

async function checkForNativeApkUpdate() {
  if (!navigator.onLine) { showToast('Sem internet para verificar atualizações.', 'info'); return; }
  const remoteUrl = resolveRemoteChangelogUrl();
  if (!remoteUrl) {
    showToast('Verificação remota indisponível nesta compilação do APK.', 'info');
    return;
  }

  const statusEl = document.getElementById('aboutUpdateStatus');
  if (statusEl) statusEl.textContent = 'Verificando nova versão do aplicativo…';

  try {
    const resp = await fetch(`${remoteUrl}?t=${Date.now()}`, { cache: 'no-store' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const remote = parseRemoteChangelogJs(await resp.text());
    if (!remote) throw new Error('Formato de changelog inválido');

    const isNewer = (remote.build > (Number(APP_INFO.build) || 0)) || cmpVer(remote.version, APP_INFO.version) > 0;
    if (!isNewer) {
      renderAbout();   // o resultado fica só no toast; o texto volta ao original
      showToast(`Você já está na versão mais recente (${APP_INFO.version}).`, 'success');
      return;
    }

    const entries = newerEntries(remote.entries, APP_INFO.version);
    if (statusEl) statusEl.textContent = `Nova versão ${remote.version} (build ${remote.build}) disponível.`;
    const notesBlock = entries.length ? `\n\n${changelogText(entries)}` : '';
    const baseMessage = `Versão instalada: ${APP_INFO.version} (build ${APP_INFO.build})\nVersão disponível: ${remote.version} (build ${remote.build})${notesBlock}`;

    const release = await findReleaseApk(remote.version);
    if (!release) {
      await ledgerlyModal({
        title: `Nova versão ${remote.version} disponível`,
        message: `${baseMessage}\n\nO arquivo da atualização ainda não está disponível para download.`,
        buttons: [{ label: 'Entendi', value: 'ok', primary: true }]
      });
      return;
    }
    const choice = await ledgerlyModal({
      title: `Nova versão ${remote.version} disponível`,
      message: baseMessage,
      buttons: [{ label: 'Atualizar agora', value: 'now', primary: true }, { label: 'Agora não', value: 'later' }]
    });
    if (choice.value === 'now') await startNativeApkUpdate(release, statusEl);
  } catch (err) {
    console.warn('Falha ao verificar atualização do APK:', err);
    renderAbout();
    showToast('Não foi possível verificar atualizações agora.', 'error');
  }
}

function offerForcedUpdate() {
  const banner = document.getElementById('updateBanner'), btn = document.getElementById('updateBtn');
  if (banner) banner.classList.remove('hidden');
  if (btn) btn.onclick = () => showUpdateDialog();
  renderAbout();
}
// Confere no servidor (ignorando service worker e cache) se há build mais novo publicado.
// Funciona mesmo se o registro do service worker falhou. Retorna 'newer' | 'same' | 'error' | 'skip'.
async function checkRemoteVersion(force = false) {
  if (isNativeApp() || !navigator.onLine) return 'error';
  const now = Date.now();
  if (!force && now - lastRemoteCheck < 5 * 60000) return 'skip';
  lastRemoteCheck = now;
  let remote = null;
  try {
    const resp = await fetch(`./changelog.js?__ver=${Math.floor(now / 300000)}`, { cache: 'no-store' });
    if (!resp.ok) return 'error';
    remote = parseRemoteChangelogJs(await resp.text());
  } catch (_) { return 'error'; }
  if (!remote) return 'error';
  const isNewer = remote.build > (Number(APP_INFO.build) || 0) || cmpVer(remote.version, APP_INFO.version) > 0;
  if (!isNewer) return 'same';
  if (pendingWorker) return 'newer';
  const reg = window.__swReg;
  if (reg) {
    try { await reg.update(); } catch (_) {}
    await new Promise(r => setTimeout(r, 2500));
    if (pendingWorker || reg.waiting) { if (!pendingWorker) setPendingUpdate(reg.waiting); return 'newer'; }
    if (reg.installing) return 'newer';   // o aviso aparece quando terminar de instalar (updatefound)
  }
  // O service worker não trouxe a versão nova: oferece atualização forçada (limpa o cache e recarrega).
  forcedRemote = remote;
  offerForcedUpdate();
  return 'newer';
}
export async function checkForUpdate() {
  if (isNativeApp()) {
    await checkForNativeApkUpdate();
    return;
  }
  if (!navigator.onLine) { showToast('Sem internet para verificar atualizações.', 'info'); return; }
  const statusEl = document.getElementById('aboutUpdateStatus');
  if (statusEl) statusEl.textContent = 'Verificando nova versão do aplicativo…';
  try { await checkForPwaUpdate(); }
  finally { renderAbout(); }   // volta ao texto original (ou mostra "nova versão pronta", se houver)
}
async function checkForPwaUpdate() {
  let reg = window.__swReg;
  if (!reg && 'serviceWorker' in navigator) {
    try {
      reg = await navigator.serviceWorker.getRegistration('./')
        || await navigator.serviceWorker.register('./service-worker.js', { scope: './', updateViaCache: 'none' });
      window.__swReg = reg;
    } catch (err) { window.__swRegError = err; }
  }
  if (reg) {
    try { await reg.update(); } catch (_) {}
    await new Promise(r => setTimeout(r, 1500));
    if (pendingWorker || reg.waiting) { if (!pendingWorker) setPendingUpdate(reg.waiting); showUpdateDialog(); return; }
    if (reg.installing) { showToast('Baixando a nova versão… tente novamente em instantes.', 'info'); return; }
  }
  const r = await checkRemoteVersion(true);
  if (r === 'newer') {
    if (pendingWorker || forcedRemote) showUpdateDialog();
    else showToast('Baixando a nova versão… tente novamente em instantes.', 'info');
    return;
  }
  if (r === 'error') { showToast('Não foi possível verificar agora.', 'error'); return; }
  showToast(`Você já está na versão mais recente (${APP_INFO.version}).`, 'success');
}
function renderAbout() {
  const set = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
  set('appVersionLabel', `${APP_INFO.version} (build ${APP_INFO.build})`);
  set('aboutVersion', `Versão ${APP_INFO.version} · build ${APP_INFO.build}`);
  set('aboutSummaryText', (pendingWorker || forcedRemote) ? 'Nova versão disponível' : 'Novidades e atualizações');
  const defaultStatus = ABOUT_DEFAULT_STATUS;
  set('aboutUpdateStatus', (pendingWorker || forcedRemote) ? 'Há uma nova versão pronta para instalar.' : defaultStatus);
  const dot = document.getElementById('updateDot'); if (dot) dot.classList.toggle('hidden', !(pendingWorker || forcedRemote));
  const ab = document.getElementById('aboutApplyBtn'); if (ab) ab.classList.toggle('hidden', !(pendingWorker || forcedRemote));
  const list = document.getElementById('aboutChangelog');
  if (list) {
    list.textContent = '';
    [...(APP_INFO.entries || [])].sort((a, b) => cmpVer(b.version, a.version)).forEach(e => {
      const box = document.createElement('div'); box.className = 'space-y-1';
      const t = document.createElement('h4'); t.className = 'text-xs font-bold text-white'; t.textContent = `Versão ${e.version}${e.date ? ' · ' + fmtChangelogDate(e.date) : ''}`;
      const ul = document.createElement('ul'); ul.className = 'list-disc pl-4 space-y-0.5 text-[11px] text-slate-300';
      (e.notes || []).forEach(n => { const li = document.createElement('li'); li.textContent = n; ul.appendChild(li); });
      box.append(t, ul); list.appendChild(box);
    });
  }
}
document.addEventListener('DOMContentLoaded', renderAbout);
// ===== FIM VERSÃO E NOVIDADES =====

window.addEventListener('unhandledrejection', e => {
  console.error(e.reason);
  try { showToast('Ocorreu um erro inesperado. Tente novamente.', 'error'); } catch (_) {}
});
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('button[title]:not([aria-label])').forEach(b => b.setAttribute('aria-label', b.title));
});
if ('serviceWorker' in navigator && !(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', async () => {
    try {
      // updateViaCache:'none' faz o navegador ignorar o cache HTTP (Pages usa max-age=600) ao buscar o SW e o changelog.js.
      const reg = await navigator.serviceWorker.register('./service-worker.js', { scope: './', updateViaCache: 'none' });
      window.__swReg = reg;
      const offer = worker => setPendingUpdate(worker);
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (w) w.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w);
        });
      });
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!reloading) { reloading = true; location.reload(); }
      });
      setInterval(() => reg.update().catch(() => {}), 3600000);
      // Checa ao abrir, ao voltar do segundo plano e ao recuperar a internet (PWA instalado quase não recarrega sozinho).
      checkRemoteVersion(true);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkRemoteVersion(); });
      window.addEventListener('online', () => checkRemoteVersion(true));
    } catch (error) {
      window.__swRegError = error; console.error('Falha ao registrar Service Worker:', error);
      checkRemoteVersion(true);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkRemoteVersion(); });
    }
  });
}

// ===== AVISO DE INSTALAÇÃO DO PWA (NAVEGADOR MOBILE) =====
const INSTALL_DISMISSED_KEY = 'ledgerly_install_dismissed';
let deferredInstallPrompt = null;
let isIosInstallFallback = false;

function isStandaloneMode() {
  try {
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
    if (window.navigator && window.navigator.standalone === true) return true;
  } catch (_) {}
  return false;
}

function isIosSafariBrowser() {
  try {
    const ua = navigator.userAgent || '';
    const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
    return Boolean(isIos && isSafari);
  } catch (_) {
    return false;
  }
}

function isInstallBannerDismissed() {
  try { return localStorage.getItem(INSTALL_DISMISSED_KEY) === '1'; } catch (_) { return false; }
}

function setInstallUiVisibility({ showBanner, showMenuBtn, iosMode = false }) {
  const banner = document.getElementById('installBanner');
  const titleEl = document.getElementById('installBannerTitle');
  const textEl = document.getElementById('installBannerText');
  const installBtn = document.getElementById('installPwaBtn');
  const menuBtn = document.getElementById('sideMenuInstallBtn');

  if (menuBtn) {
    menuBtn.classList.toggle('hidden', !showMenuBtn);
  }
  if (!banner) return;

  if (!showBanner) {
    banner.classList.add('hidden');
    return;
  }

  // Não sobrepõe o banner de atualização se ele já estiver visível.
  const updateBanner = document.getElementById('updateBanner');
  if (updateBanner && !updateBanner.classList.contains('hidden')) {
    banner.classList.add('hidden');
    return;
  }

  if (iosMode) {
    if (titleEl) titleEl.textContent = 'Instalar Ledgerly Pro no iPhone/iPad';
    if (textEl) textEl.textContent = 'Toque em Compartilhar e depois em “Adicionar à Tela de Início”.';
    if (installBtn) installBtn.classList.add('hidden');
  } else {
    if (titleEl) titleEl.textContent = 'Instalar Ledgerly Pro no celular';
    if (textEl) textEl.textContent = 'Acesso rápido pela tela inicial e uso em tela cheia.';
    if (installBtn) installBtn.classList.remove('hidden');
  }
  banner.classList.remove('hidden');
}

function refreshInstallPromptUI() {
  if (isNativeApp() || isStandaloneMode()) {
    setInstallUiVisibility({ showBanner: false, showMenuBtn: false });
    return;
  }
  const dismissed = isInstallBannerDismissed();
  if (deferredInstallPrompt) {
    setInstallUiVisibility({ showBanner: !dismissed, showMenuBtn: true, iosMode: false });
    return;
  }
  if (isIosInstallFallback) {
    setInstallUiVisibility({ showBanner: !dismissed, showMenuBtn: true, iosMode: true });
    return;
  }
  setInstallUiVisibility({ showBanner: false, showMenuBtn: false });
}

export async function triggerPwaInstall() {
  try { toggleSideMenu(false); } catch (_) {}
  if (isNativeApp() || isStandaloneMode()) {
    setInstallUiVisibility({ showBanner: false, showMenuBtn: false });
    return;
  }

  if (deferredInstallPrompt) {
    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    try {
      await promptEvent.prompt();
      await promptEvent.userChoice;
    } catch (err) {
      console.warn('Prompt de instalação PWA não concluído:', err);
    } finally {
      setInstallUiVisibility({ showBanner: false, showMenuBtn: false });
    }
    return;
  }

  if (isIosInstallFallback) {
    await ledgerlyModal({
      title: 'Instalar Ledgerly Pro no iOS',
      message: '1. Toque no botão Compartilhar na barra do Safari.\n2. Role e toque em “Adicionar à Tela de Início”.\n3. Confirme em “Adicionar” para abrir o app em tela cheia.',
      buttons: [{ label: 'Entendi', value: 'ok', primary: true }]
    });
    return;
  }

  showToast('Use o menu do navegador e toque em “Instalar aplicativo” ou “Adicionar à tela inicial”.', 'info');
}

export function dismissInstallBanner() {
  try { localStorage.setItem(INSTALL_DISMISSED_KEY, '1'); } catch (_) {}
  const banner = document.getElementById('installBanner');
  if (banner) banner.classList.add('hidden');
}

if (!isNativeApp()) {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    isIosInstallFallback = false;
    refreshInstallPromptUI();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    isIosInstallFallback = false;
    try { localStorage.removeItem(INSTALL_DISMISSED_KEY); } catch (_) {}
    setInstallUiVisibility({ showBanner: false, showMenuBtn: false });
    showToast('Ledgerly Pro instalado com sucesso!', 'success');
  });

  document.addEventListener('DOMContentLoaded', () => {
    if (!isStandaloneMode() && !deferredInstallPrompt && isIosSafariBrowser()) {
      isIosInstallFallback = true;
    }
    refreshInstallPromptUI();
  });
}
// ===== FIM AVISO DE INSTALAÇÃO DO PWA =====
