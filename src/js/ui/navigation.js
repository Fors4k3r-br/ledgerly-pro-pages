// Navegação entre abas/menu, temas em runtime, formatação, diálogos, modais e notificações toast.

import { isNativeApp, nativeSetSystemBarStyle } from '../native/native-bridge.js';
import { isAppExited, isPrivacyMode, setIsPrivacyMode } from '../core/state.js';
import { refreshAllViews, verifyAppPin } from '../core/events.js';

// Temas
const THEMES = { default: { name: 'Padrão (atual)', meta: '#090d16' }, dark: { name: 'Escuro', meta: '#050505' }, light: { name: 'Claro', meta: '#f1f5f9' } };
function currentTheme() { const t = document.documentElement.getAttribute('data-theme'); return THEMES[t] ? t : 'default'; }
export function applyTheme(t) {
  t = THEMES[t] ? t : 'default';
  document.documentElement.setAttribute('data-theme', t);
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', THEMES[t].meta);
  nativeSetSystemBarStyle(t);
}
export function setTheme(t) { try { localStorage.setItem('ledgerly_theme', t); } catch (_) {} applyTheme(t); refreshAllViews(); }
export function themeRgb(n, a) {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--s-' + n).trim().replace(/\s+/g, ',') || '11,17,30';
  return a == null ? `rgb(${v})` : `rgba(${v},${a})`;
}
export function renderThemeCard() {
  const cur = currentTheme();
  Object.keys(THEMES).forEach(k => {
    const el = document.getElementById('themeOpt-' + k); if (!el) return;
    el.classList.toggle('border-emerald-500', k === cur); el.classList.toggle('border-slate-800', k !== cur);
    const r = el.querySelector('input'); if (r) r.checked = (k === cur);
  });
  const s = document.getElementById('themeSummaryText'); if (s) s.textContent = THEMES[cur].name;
}

// =========================================================================
// 10. NAVEGAÇÃO ENTRE ABAS, SUB-ABAS E UTILITÁRIOS VISUAIS
// =========================================================================
let lastInputWasKeyboard = false;
document.addEventListener('keydown', event => {
  if (event.key === 'Tab' || event.key === 'Enter' || event.key === ' ' || event.key.startsWith('Arrow')) {
    lastInputWasKeyboard = true;
  }
}, true);
document.addEventListener('pointerdown', () => { lastInputWasKeyboard = false; }, true);

function clearToolbarFocus() {
  if (lastInputWasKeyboard) return;
  const active = document.activeElement;
  if (active instanceof HTMLElement && active.closest('#bottomNavigation, #sideMenu, header')) {
    active.blur();
  }
}

// Pilha controlada de navegação (botão Voltar):
// - 'carteira' fixa na posição 0 + até 5 telas principais recentes (máx. 6 entradas).
// - Somente telas principais entram no array; subtelas retornam para a tela pai.
// - Sem duplicidade de abas nas recentes (apenas move de posição); 'carteira' é a única
//   que pode aparecer uma segunda vez após a posição fixa 0.
// - Cada navegação ou abertura de overlay por gesto real do usuário grava um passo no
//   window.history (e NUNCA dentro do popstate), evitando que o Chrome Android marque
//   entradas como skippable (History Manipulation Intervention).
const MAIN_TABS = new Set(['carteira', 'posicoes', 'adicionar', 'relatorios', 'proventos', 'desempenho', 'conferencia', 'config']);
const NESTED_SUBTAB_PARENT = { sync: 'banco', 'api-brapi': 'apis' };
const MAX_RECENT_TABS = 5;
const NAV_SESSION_ID = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const tabHistory = ['carteira'];
let currentTabId = 'carteira';
let browserHistoryDepth = 0;
let handlingPopstate = false;

export function getCurrentTabId() {
  return currentTabId;
}

export function getTabHistorySnapshot() {
  return tabHistory.slice();
}

export function getBrowserHistoryDepth() {
  return browserHistoryDepth;
}

export function setHandlingPopstate(flag) {
  handlingPopstate = Boolean(flag);
}

export function syncBrowserHistoryDepth(state) {
  if (state && state.sid === NAV_SESSION_ID && typeof state.depth === 'number' && Number.isFinite(state.depth)) {
    browserHistoryDepth = Math.max(0, state.depth);
  } else {
    browserHistoryDepth = Math.max(0, browserHistoryDepth - 1);
  }
}

export function armBackHistory() {
  if (isNativeApp() || handlingPopstate || isAppExited || browserHistoryDepth > 0) return;
  try {
    browserHistoryDepth = 1;
    history.pushState({ ledgerly: 'base', sid: NAV_SESSION_ID, depth: 1, tab: currentTabId }, '', `#${currentTabId}`);
  } catch (_) {}
}

export function pushOverlayHistoryStep(tag = 'overlay', tabId = currentTabId) {
  if (isNativeApp() || handlingPopstate || isAppExited) return;
  try {
    browserHistoryDepth += 1;
    history.pushState({ ledgerly: 'step', sid: NAV_SESSION_ID, depth: browserHistoryDepth, tag, tab: tabId }, '', `#${tabId}`);
  } catch (_) {}
}

// Recua apenas as entradas da sessão atual (mesmo documento) até depth 0,
// sem jamais ultrapassar o início do documento (o que causaria recarga do app).
export function rewindSameDocumentHistory() {
  if (isNativeApp()) return false;
  try {
    const st = history.state;
    if (st && st.sid === NAV_SESSION_ID && typeof st.depth === 'number' && st.depth > 0) {
      const steps = Math.floor(st.depth);
      browserHistoryDepth = 0;
      history.go(-steps);
      return true;
    }
  } catch (_) {}
  return false;
}

// Normaliza entradas "órfãs" de sessões anteriores do app. Depois de qualquer recarga
// (atualização do service worker, "Entrar novamente", restauração do Android), as entradas
// empilhadas pela sessão anterior continuam no histórico, atrás da raiz atual. O Voltar
// então volta para uma delas, o Android recarrega o app (tela de bloqueio) e ele nunca
// fecha. Aqui voltamos até a primeira entrada real, para que o próximo Voltar feche o PWA.
let rewindingStaleHistory = false;
export function consumeStaleHistoryRewind() {
  if (!rewindingStaleHistory) return false;
  rewindingStaleHistory = false;
  try {
    history.replaceState({ ledgerly: 'root', sid: NAV_SESSION_ID, depth: 0, tab: currentTabId }, '', `#${currentTabId}`);
  } catch (_) {}
  return true;
}

function rewindStaleHistoryIfNeeded() {
  try {
    const st = history.state;
    if (st && st.ledgerly && st.sid !== NAV_SESSION_ID && typeof st.depth === 'number' && st.depth > 0) {
      rewindingStaleHistory = true;
      history.go(-Math.floor(st.depth));
      return true;
    }
  } catch (_) {}
  return false;
}

// Página restaurada do cache de navegação (bfcache) depois de "Sair": o JS antigo ainda está
// com bancos fechados. Recarrega para voltar a um estado limpo (tela de bloqueio).
window.addEventListener('pageshow', event => {
  if (event.persisted && isAppExited) {
    try { location.reload(); } catch (_) {}
  }
});

export function initNavigationHistory() {
  tabHistory.length = 0;
  tabHistory.push('carteira');
  currentTabId = 'carteira';
  browserHistoryDepth = 0;
  if (isNativeApp()) return;
  if (rewindStaleHistoryIfNeeded()) return;
  try {
    // Não chama pushState no carregamento (sem gesto do usuário) para não acionar
    // a proteção anti-hijack do Chrome; a base é armada no primeiro toque real.
    history.replaceState({ ledgerly: 'root', sid: NAV_SESSION_ID, depth: 0, tab: 'carteira' }, '', '#carteira');
  } catch (_) {}
}

// No primeiro toque/tecla real enquanto na profundidade 0 (somente PWA), arma a entrada base para
// que o último clique no botão Voltar dispare popstate e abra o fluxo de confirmação de saída.
if (!isNativeApp()) {
  document.addEventListener('pointerdown', event => {
    if (isAppExited) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target && target.closest('#exitAppOverlay')) return;
    armBackHistory();
  }, true);
}

function recordMainTab(tabId) {
  if (!MAIN_TABS.has(tabId)) return;
  if (tabHistory[tabHistory.length - 1] === tabId) return;

  // Move se já existir na fatia de recentes (índice >= 1), preservando 'carteira' fixa no índice 0.
  const existingIdx = tabHistory.indexOf(tabId, 1);
  if (existingIdx !== -1) {
    tabHistory.splice(existingIdx, 1);
  }

  // Se o array ficou só com a base fixa 'carteira', não duplica 'carteira' no índice 1.
  if (tabId === 'carteira' && tabHistory.length === 1) return;

  tabHistory.push(tabId);

  // Mantém base fixa ('carteira') + no máximo 5 recentes (total <= 6).
  while (tabHistory.length > MAX_RECENT_TABS + 1) {
    tabHistory.splice(1, 1);
  }
  // Evita 'carteira' colada no índice 1 imediatamente após a base fixa no índice 0.
  while (tabHistory.length > 1 && tabHistory[1] === 'carteira') {
    tabHistory.splice(1, 1);
  }
}

export function closeTopmostModalOnly() {
  const dynamicModals = document.querySelectorAll('[data-ledgerly-modal="1"]');
  if (dynamicModals.length) {
    const top = dynamicModals[dynamicModals.length - 1];
    if (typeof top._cancelModal === 'function') top._cancelModal();
    else top.remove();
    return true;
  }
  const confirmModal = document.getElementById('customDialogModal');
  if (confirmModal && !confirmModal.classList.contains('hidden')) {
    const cancelBtn = document.getElementById('dialogCancelBtn');
    if (cancelBtn) cancelBtn.click();
    else confirmModal.classList.add('hidden');
    return true;
  }
  return false;
}

export function closeTopmostOverlay() {
  if (closeTopmostModalOnly()) return true;

  const noteViewer = document.getElementById('noteViewer');
  if (noteViewer) {
    noteViewer.remove();
    document.body.style.overflow = '';
    return true;
  }

  const calcModal = document.getElementById('calculatorModal');
  if (calcModal && !calcModal.classList.contains('hidden')) {
    calcModal.classList.add('hidden');
    return true;
  }

  const provSheet = document.getElementById('provSheet');
  if (provSheet && !provSheet.classList.contains('hidden')) {
    provSheet.classList.add('hidden');
    return true;
  }

  const syncPanel = document.getElementById('syncStatusPopover');
  if (syncPanel && !syncPanel.classList.contains('hidden')) {
    syncPanel.classList.add('hidden');
    syncPanel.setAttribute('aria-hidden', 'true');
    const syncBtn = document.getElementById('dbStatusBadge');
    if (syncBtn) syncBtn.setAttribute('aria-expanded', 'false');
    return true;
  }

  const sideMenu = document.getElementById('sideMenu');
  if (sideMenu && sideMenu.classList.contains('menu-open')) {
    toggleSideMenu(false);
    return true;
  }

  return false;
}

export function handleAppBackNavigation() {
  // 1. Primeiro fecha qualquer modal, folha ou menu lateral aberto
  if (closeTopmostOverlay()) {
    return 'handled';
  }

  // 2. Se estiver em uma subtela (fora do array principal), sobe para a tela pai
  if (!MAIN_TABS.has(currentTabId)) {
    const target = NESTED_SUBTAB_PARENT[currentTabId] || tabHistory[tabHistory.length - 1] || 'carteira';
    switchTab(target, false);
    return 'handled';
  }

  // 3. Se houver telas recentes na pilha, volta para a anterior
  if (tabHistory.length > 1) {
    tabHistory.pop();
    const prevTab = tabHistory[tabHistory.length - 1] || 'carteira';
    switchTab(prevTab, false);
    return 'handled';
  }

  // 4. Na tela inicial fixa ('carteira') sem histórico anterior -> acionar fluxo de Sair
  return 'root';
}

export function toggleSideMenu(open) {
  const panel = document.getElementById('sideMenu');
  const backdrop = document.getElementById('sideMenuBackdrop');
  const trigger = document.querySelector('[data-bottom-tab="menu"]');
  if (!panel || !backdrop) return;
  const wasOpen = panel.classList.contains('menu-open');
  const shouldOpen = typeof open === 'boolean' ? open : !wasOpen;
  panel.classList.toggle('menu-open', shouldOpen);
  backdrop.classList.toggle('menu-open', shouldOpen);
  panel.setAttribute('aria-hidden', String(!shouldOpen));
  backdrop.setAttribute('aria-hidden', String(!shouldOpen));
  if (trigger) trigger.setAttribute('aria-expanded', String(shouldOpen));
  document.body.classList.toggle('bottom-sheet-open', shouldOpen);
  if (shouldOpen) {
    if (!wasOpen) {
      pushOverlayHistoryStep('side-menu', currentTabId);
      import('../pwa/updates-and-sw.js').then(m => { if (m && m.refreshInstallPromptUI) m.refreshInstallPromptUI(); }).catch(() => {});
    }
    if (lastInputWasKeyboard) {
      const closeBtn = panel.querySelector('button[aria-label="Fechar menu"]');
      if (closeBtn) closeBtn.focus();
    } else {
      clearToolbarFocus();
    }
  } else if (wasOpen) {
    if (lastInputWasKeyboard && trigger) trigger.focus({ preventScroll: true });
    else clearToolbarFocus();
  }
}
export function navigateFromMenu(tabId) { toggleSideMenu(false); switchTab(tabId); }
export function navigateFromBottom(tabId) { toggleSideMenu(false); switchTab(tabId); }
document.addEventListener('keydown', event => { if (event.key === 'Escape') toggleSideMenu(false); });

export function switchTab(tabId, recordHistory = true) {
  toggleSideMenu(false);
  clearToolbarFocus();
  const tabs = ['carteira', 'posicoes', 'ativo', 'adicionar', 'relatorios', 'proventos', 'desempenho', 'conferencia', 'config', 'banco', 'seguranca', 'apis', 'api-brapi', 'temas', 'sync', 'sobre'];
  if (!tabs.includes(tabId)) tabId = 'carteira';
  const prevTabId = currentTabId;
  currentTabId = tabId;
  tabs.forEach(t => {
    const section = document.getElementById(`tab-${t}`);
    if (section) {
      section.classList.toggle('hidden', t !== tabId);
    }
  });

  const activeNavId = ['banco', 'seguranca', 'apis', 'api-brapi', 'temas', 'sync', 'sobre'].includes(tabId) ? 'config' : (tabId === 'ativo' ? 'posicoes' : tabId);
  document.querySelectorAll('[data-menu-tab]').forEach(btn => btn.classList.toggle('active', btn.dataset.menuTab === activeNavId));
  document.querySelectorAll('[data-bottom-tab]').forEach(btn => { const isMenu = btn.dataset.bottomTab === 'menu'; const represented = ['carteira', 'posicoes', 'adicionar', 'relatorios'].includes(activeNavId); btn.classList.toggle('active', isMenu ? !represented : btn.dataset.bottomTab === activeNavId); });

  { const sc = document.getElementById('appScroll'); (sc && sc.scrollTo ? sc : window).scrollTo({ top: 0, behavior: 'smooth' }); }

  if (recordHistory) {
    const changed = prevTabId !== tabId;
    recordMainTab(tabId);
    if (changed) {
      pushOverlayHistoryStep('tab:' + tabId, tabId);
    }
  }

  refreshAllViews();
}

export function switchAddSubTab(subTab) {
  const subImportar = document.getElementById('subtab-importar');
  const subManual = document.getElementById('subtab-manual');
  const btnImportar = document.getElementById('subtab-btn-importar');
  const btnManual = document.getElementById('subtab-btn-manual');

  if (subTab === 'manual') {
    subImportar.classList.add('hidden');
    subManual.classList.remove('hidden');
    btnManual.className = 'py-2.5 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 bg-emerald-500 text-slate-950 shadow-md';
    btnImportar.className = 'py-2.5 px-3 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-2 text-slate-300 hover:bg-slate-800/70';
  } else {
    subManual.classList.add('hidden');
    subImportar.classList.remove('hidden');
    btnImportar.className = 'py-2.5 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 bg-emerald-500 text-slate-950 shadow-md';
    btnManual.className = 'py-2.5 px-3 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-2 text-slate-300 hover:bg-slate-800/70';
  }
  lucide.createIcons();
}

export function openAddAssetsSubTab(subTab) {
  switchTab('adicionar');
  switchAddSubTab(subTab);
}

export function togglePrivacyMode() {
  clearToolbarFocus();
  setIsPrivacyMode(!isPrivacyMode);
  const icon = document.getElementById('privacyIcon');
  icon.setAttribute('data-lucide', isPrivacyMode ? 'eye-off' : 'eye');
  refreshAllViews();
}



// Mantém a barra inferior ancorada/encoberta quando o teclado abre, sem bloquear a rolagem dos campos de texto.
(function initBottomNavKeyboardGuard() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  let fullHeight = window.innerHeight || document.documentElement.clientHeight || 0;

  const isTextField = el => {
    if (!(el instanceof HTMLElement)) return false;
    const tag = el.tagName;
    if (tag === 'TEXTAREA' || el.isContentEditable) return true;
    if (tag === 'INPUT') {
      const t = (el.type || 'text').toLowerCase();
      return !['checkbox', 'radio', 'range', 'file', 'button', 'submit', 'reset', 'color'].includes(t);
    }
    return false;
  };

  const syncBottomNavWithKeyboard = () => {
    const nav = document.getElementById('bottomNavigation');
    if (!nav) return;
    const vv = window.visualViewport;
    const currentH = vv ? vv.height : (window.innerHeight || document.documentElement.clientHeight || fullHeight);
    if (!vv && currentH > fullHeight) fullHeight = currentH;
    const refH = vv ? Math.max(fullHeight, window.innerHeight || 0, vv.height) : fullHeight;
    const delta = Math.max(0, Math.round(refH - currentH));
    const focusedInput = isTextField(document.activeElement);
    const kbOpen = delta > 110 || (focusedInput && delta > 60);

    if (kbOpen) {
      const navH = nav.getBoundingClientRect().height || 80;
      nav.style.setProperty('--bottom-nav-kb-offset', `${Math.max(delta, navH)}px`);
      nav.classList.add('kb-hidden');
    } else {
      nav.style.setProperty('--bottom-nav-kb-offset', '0px');
      nav.classList.remove('kb-hidden');
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncBottomNavWithKeyboard, { once: true });
  } else {
    syncBottomNavWithKeyboard();
  }

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncBottomNavWithKeyboard);
  }
  window.addEventListener('resize', () => {
    if (!window.visualViewport) {
      const h = window.innerHeight || document.documentElement.clientHeight || 0;
      if (h > fullHeight) fullHeight = h;
    }
    syncBottomNavWithKeyboard();
  });
  document.addEventListener('focusin', e => {
    if (isTextField(e.target)) {
      setTimeout(() => {
        syncBottomNavWithKeyboard();
        try {
          e.target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        } catch (_) {}
      }, 180);
    }
  }, true);
  document.addEventListener('focusout', () => {
    setTimeout(syncBottomNavWithKeyboard, 120);
  }, true);
})();

// Mantém janelas modais centralizadas e roláveis ACIMA do teclado virtual no celular (visualViewport).
function attachViewportFit(overlay, box) {
  const vv = window.visualViewport;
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
    overlay.style.top = '';
    overlay.style.left = '';
    overlay.style.width = '';
    overlay.style.height = '';
    overlay.style.bottom = '';
    overlay.style.right = '';
    if (box) box.style.maxHeight = '';
  };
}

let activeConfirmViewportCleanup = null;

// Modal de Confirmação com suporte a verificação de PIN
export function openConfirmDialog({ title, message, requirePin = false, onConfirm }) {
  const modal = document.getElementById('customDialogModal');
  const card = document.getElementById('customDialogCard');
  document.getElementById('dialogTitle').textContent = title;
  document.getElementById('dialogMessage').textContent = message;
  const pinWrapper = document.getElementById('dialogPasswordWrapper');
  const pinInput = document.getElementById('dialogSecurityPin');
  pinInput.value = '';

  if (activeConfirmViewportCleanup) {
    activeConfirmViewportCleanup();
    activeConfirmViewportCleanup = null;
  }

  if (requirePin) {
    pinWrapper.classList.remove('hidden');
  } else {
    pinWrapper.classList.add('hidden');
  }

  modal.classList.remove('hidden');
  activeConfirmViewportCleanup = attachViewportFit(modal, card);
  pushOverlayHistoryStep('confirm-dialog', currentTabId);

  const closeModal = () => {
    if (activeConfirmViewportCleanup) {
      activeConfirmViewportCleanup();
      activeConfirmViewportCleanup = null;
    }
    pinInput.onkeydown = null;
    modal.classList.add('hidden');
  };

  const confirmBtn = document.getElementById('dialogConfirmBtn');
  document.getElementById('dialogCancelBtn').onclick = () => {
    closeModal();
    if (!handlingPopstate) armBackHistory();
  };

  confirmBtn.onclick = async () => {
    if (requirePin) {
      if (!(await verifyAppPin(pinInput.value.trim()))) {
        showToast('PIN incorreto! Operação negada.', 'error');
        pinInput.value = '';
        pinInput.focus();
        return;
      }
    }
    closeModal();
    if (onConfirm) await onConfirm();
  };

  if (requirePin) {
    pinInput.onkeydown = e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        confirmBtn.click();
      }
    };
    setTimeout(() => {
      pinInput.focus();
      try { pinInput.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
    }, 80);
  }
}

// Janela de diálogo simples (senha, PIN, conflito, confirmação)
export function ledgerlyModal({ title, message, password = 0, passwordPlaceholder = 'Senha de sincronização', minLength = 8, inputMode = '', buttons }) {
  return new Promise(resolve => {
    const ov = document.createElement('div');
    ov.dataset.ledgerlyModal = '1';
    ov.className = 'fixed inset-0 z-[200] bg-black/70 flex items-center justify-center p-4';
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    const box = document.createElement('div');
    box.className = 'glass-card w-full max-w-sm max-h-[85vh] overflow-y-auto rounded-2xl p-5 space-y-3 border border-slate-700';
    const h3 = document.createElement('h3'); h3.className = 'text-base font-bold text-white'; h3.textContent = title;
    const p = document.createElement('p'); p.className = 'text-xs text-slate-300 whitespace-pre-line'; p.textContent = message;
    box.append(h3, p);
    const inputs = [];
    const isNumeric = inputMode === 'numeric';
    for (let i = 0; i < password; i++) {
      const inp = document.createElement('input');
      inp.type = 'password';
      inp.autocomplete = i ? 'new-password' : 'current-password';
      if (inputMode) {
        inp.inputMode = inputMode;
        inp.setAttribute('inputmode', inputMode);
      }
      inp.placeholder = i ? (isNumeric ? 'Repita o PIN' : 'Repita a senha') : passwordPlaceholder;
      inp.setAttribute('aria-label', inp.placeholder);
      inp.className = 'w-full bg-slate-900 border border-slate-700 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none' + (isNumeric ? ' font-mono text-center' : '');
      inp.addEventListener('focus', () => {
        setTimeout(() => {
          try { inp.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
        }, 150);
      });
      box.appendChild(inp); inputs.push(inp);
    }
    const err = document.createElement('p'); err.className = 'hidden text-xs text-rose-300'; box.appendChild(err);
    const row = document.createElement('div'); row.className = 'flex flex-col gap-2 pt-1';
    let detachViewport = () => {};
    let primaryBtn = null;
    buttons.forEach(b => {
      const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = b.label;
      btn.className = 'w-full px-4 py-2.5 rounded-xl text-xs font-bold ' + (b.primary ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950' : 'bg-slate-800 hover:bg-slate-700 text-slate-200');
      if (b.primary) primaryBtn = btn;
      btn.onclick = () => {
        if (b.needsPw) {
          if (inputs[0].value.length < minLength) {
            err.textContent = isNumeric ? `Use pelo menos ${minLength} dígitos.` : `Use pelo menos ${minLength} caracteres.`;
            err.classList.remove('hidden');
            try { err.scrollIntoView({ block: 'nearest' }); } catch (_) {}
            return;
          }
          if (inputs[1] && inputs[1].value !== inputs[0].value) {
            err.textContent = isNumeric ? 'Os PINs não conferem.' : 'As senhas não conferem.';
            err.classList.remove('hidden');
            try { err.scrollIntoView({ block: 'nearest' }); } catch (_) {}
            return;
          }
        }
        detachViewport();
        ov.remove();
        resolve({ value: b.value, pw: inputs[0] ? inputs[0].value : '' });
      };
      row.appendChild(btn);
    });
    if (inputs.length && primaryBtn) {
      inputs.forEach((inp, idx) => {
        inp.addEventListener('keydown', e => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          if (idx + 1 < inputs.length) inputs[idx + 1].focus();
          else primaryBtn.click();
        });
      });
    }
    ov._cancelModal = () => {
      detachViewport();
      ov.remove();
      resolve({ value: 'cancel', pw: '' });
    };
    box.appendChild(row); ov.appendChild(box); document.body.appendChild(ov);
    detachViewport = attachViewportFit(ov, box);
    pushOverlayHistoryStep('modal', currentTabId);
    if (inputs[0]) {
      setTimeout(() => {
        inputs[0].focus();
        try { inputs[0].scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
      }, 80);
    }
  });
}

export function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  const colorMap = {
    success: 'border-emerald-500/50 bg-slate-900/95 text-emerald-300',
    error: 'border-rose-500/50 bg-slate-900/95 text-rose-300',
    info: 'border-indigo-500/50 bg-slate-900/95 text-indigo-300'
  };
  toast.className = `p-3.5 rounded-2xl border shadow-xl text-xs font-semibold flex items-center justify-between gap-2 backdrop-blur-md transition-all ${colorMap[type] || colorMap.info}`;
  const span = document.createElement('span');
  span.textContent = message;
  toast.appendChild(span);
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 300);
  }, 3400);
}
