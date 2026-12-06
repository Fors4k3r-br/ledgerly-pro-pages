// Central de segurança do aplicativo: PIN PBKDF2, biometria WebAuthn,
// criptografia em repouso no IndexedDB (AES-256-GCM), auto-bloqueio e proteção em segundo plano.

import { db, dailyDb, isAppExited, setDailyDb, setDb, setIsAppExited, setIsPrivacyMode } from '../core/state.js';
import { arrayBufferToBase64, bytesOf, hexOf } from '../core/utils.js';
import { registerPinVerifier } from '../core/events.js';
import {
  emergencyResetLocalStorage,
  finishInitEncryptedSQLite,
  getSetting,
  persistSQLiteToIndexedDB,
  setSetting,
  setSettingsBatch,
  waitForPendingPersist
} from '../core/database.js';
import {
  clearLocalVault,
  enableLocalVaultWithPin,
  hasVaultBioKey,
  isLocalVaultActive,
  loadVaultMeta,
  restoreLocalVault,
  rewrapVaultForNewPin,
  suspendLocalVault,
  syncVaultBiometrics,
  unlockVaultWithBioKey,
  unlockVaultWithPin
} from './local-vault.js';
import { isNativeApp, nativeAddAppStateListener, nativeBiometricAuthenticate, nativeBiometryAvailable, nativeExitApp, nativeSetPrivacyScreen, nativeSetRecentsHidden } from '../native/native-bridge.js';
import { ledgerlyModal, openConfirmDialog, rewindSameDocumentHistory, showToast, switchTab, toggleSideMenu } from '../ui/navigation.js';

// =========================================================================
// 1. HASH / VERIFICAÇÃO DE PIN (PBKDF2-SHA256) E CONTROLE DE TENTATIVAS
// =========================================================================
async function sha256Hash(text) {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
}

const PIN_ITERATIONS = 210000;
async function pbkdf2Hex(pin, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return hexOf(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}
async function hashPin(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${PIN_ITERATIONS}$${hexOf(salt)}$${await pbkdf2Hex(pin, salt, PIN_ITERATIONS)}`;
}
async function verifyPin(pin, stored) {
  if (!stored) return false;
  if (stored.startsWith('pbkdf2$')) {
    const [, it, saltHex, hashHex] = stored.split('$');
    return (await pbkdf2Hex(pin, bytesOf(saltHex), parseInt(it, 10))) === hashHex;
  }
  // Hash legado (SHA-256 sem salt): valida e migra automaticamente para PBKDF2
  if ((await sha256Hash(pin)) === stored) {
    try { await setSetting('security_pin_hash', await hashPin(pin)); } catch (_) {}
    return true;
  }
  return false;
}
const PIN_GUARD_DB = 'Ledgerly_PinGuard';
const PIN_GUARD_STORE = 'state';
const PIN_GUARD_KEY = 'attempts_v2';
function openPinGuardDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PIN_GUARD_DB, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(PIN_GUARD_STORE)) req.result.createObjectStore(PIN_GUARD_STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function readPinGuard() {
  const db = await openPinGuardDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PIN_GUARD_STORE, 'readonly');
    const req = tx.objectStore(PIN_GUARD_STORE).get(PIN_GUARD_KEY);
    req.onsuccess = () => {
      const saved = req.result || {};
      // Importa o contador antigo sem zerar um bloqueio que já esteja ativo.
      const legacyFails = Math.max(0, Number(localStorage.getItem('ledgerly_pin_fails')) || 0);
      const legacyLock = Math.max(0, Number(localStorage.getItem('ledgerly_pin_lock')) || 0);
      resolve({ fails: Math.max(legacyFails, Number(saved.fails) || 0), lockUntil: Math.max(legacyLock, Number(saved.lockUntil) || 0) });
    };
    tx.oncomplete = () => db.close();
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
async function writePinGuard(state) {
  const db = await openPinGuardDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PIN_GUARD_STORE, 'readwrite');
    tx.objectStore(PIN_GUARD_STORE).put(state, PIN_GUARD_KEY);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('Bloqueio de PIN não foi persistido.')); };
  });
}
async function pinLockRemaining() {
  try { const state = await readPinGuard(); return Math.max(0, Math.ceil((state.lockUntil - Date.now()) / 1000)); }
  catch (_) { try { return Math.max(0, Math.ceil((Number(localStorage.getItem('ledgerly_pin_lock')) - Date.now()) / 1000)); } catch (_) { return 0; } }
}
const PIN_FREE_ATTEMPTS = 5;
// Espera após o erro número n: 5º = 30s, 6º = 1 min, 7º = 2, 8º = 4, 9º = 8, 10º = 16, a partir do 11º = 30 min.
function pinDelaySeconds(n) {
  return n >= PIN_FREE_ATTEMPTS ? Math.min(1800, 30 * (2 ** Math.min(6, n - PIN_FREE_ATTEMPTS))) : 0;
}
function formatPinClock(totalSec) {
  const s = Math.max(0, Math.ceil(totalSec));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}
function formatPinDelay(sec) {
  if (sec < 60) return sec + ' segundos';
  const m = Math.round(sec / 60);
  return m === 1 ? '1 minuto' : m + ' minutos';
}
async function pinGuardSnapshot() {
  try { const st = await readPinGuard(); return { fails: st.fails, lockUntil: st.lockUntil }; }
  catch (_) {
    try { return { fails: Math.max(0, Number(localStorage.getItem('ledgerly_pin_fails')) || 0), lockUntil: Math.max(0, Number(localStorage.getItem('ledgerly_pin_lock')) || 0) }; }
    catch (__) { return { fails: 0, lockUntil: 0 }; }
  }
}

// Tela de PIN: contagem de erros e tempo restante do bloqueio (contagem regressiva ao vivo).
let pinGuardTimer = null;
function stopPinGuardTimer() { if (pinGuardTimer) { clearInterval(pinGuardTimer); pinGuardTimer = null; } }
function setPinControlsDisabled(disabled) {
  ['unlockPinInput', 'unlockSubmitBtn'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.disabled = disabled;
    el.style.opacity = disabled ? '0.5' : '';
    el.style.cursor = disabled ? 'not-allowed' : '';
  });
}
function setPinGuardMessage(text, tone) {
  const el = document.getElementById('unlockGuardMsg');
  if (!el) return;
  if (!text) { el.textContent = ''; el.classList.add('hidden'); return; }
  el.textContent = text;
  el.classList.remove('hidden', 'text-rose-400', 'text-amber-400');
  el.classList.add(tone === 'lock' ? 'text-rose-400' : 'text-amber-400');
}
function clearPinGuardUI() {
  stopPinGuardTimer();
  setPinGuardMessage('');
  setPinControlsDisabled(false);
}
async function renderPinGuardUI() {
  stopPinGuardTimer();
  const { fails, lockUntil } = await pinGuardSnapshot();
  const warn = () => {
    if (fails <= 0) return '';
    const next = `A próxima tentativa errada bloqueia por ${formatPinDelay(pinDelaySeconds(fails + 1))}.`;
    if (fails < PIN_FREE_ATTEMPTS) {
      return fails === PIN_FREE_ATTEMPTS - 1
        ? `Tentativas incorretas: ${fails} de ${PIN_FREE_ATTEMPTS}. ${next}`
        : `Tentativas incorretas: ${fails} de ${PIN_FREE_ATTEMPTS}.`;
    }
    return `Tentativas incorretas: ${fails}. ${next}`;
  };
  const remaining = () => Math.max(0, Math.ceil((lockUntil - Date.now()) / 1000));
  if (remaining() > 0) {
    setPinControlsDisabled(true);
    const tick = () => {
      const left = remaining();
      if (left > 0) setPinGuardMessage(`Bloqueado por excesso de tentativas. Tente novamente em ${formatPinClock(left)}.`, 'lock');
      return left > 0;
    };
    tick();
    pinGuardTimer = setInterval(() => {
      if (tick()) return;
      stopPinGuardTimer();
      setPinControlsDisabled(false);
      setPinGuardMessage(`Você já pode tentar novamente. ${warn()}`, 'warn');
      const input = document.getElementById('unlockPinInput');
      if (input) input.focus();
    }, 1000);
    return;
  }
  setPinControlsDisabled(false);
  setPinGuardMessage(warn(), 'warn');
}
async function reportWrongPin() {
  showUnlockError('PIN incorreto. Verifique e tente novamente.');
  await renderPinGuardUI();
}

async function pinRegisterFail() {
  try {
    const state = await readPinGuard();
    const n = state.fails + 1;
    // Backoff progressivo, persistido fora do localStorage: 30s, 1m, 2m... até 30m.
    const delay = pinDelaySeconds(n);
    const next = { fails: n, lockUntil: delay ? Math.max(state.lockUntil, Date.now() + delay * 1000) : state.lockUntil };
    await writePinGuard(next);
    try { localStorage.setItem('ledgerly_pin_fails', String(n)); if (next.lockUntil) localStorage.setItem('ledgerly_pin_lock', String(next.lockUntil)); } catch (_) {}
  } catch (err) { console.error('Não foi possível persistir o controle de tentativas do PIN:', err); }
}
async function pinResetFails() {
  try { await writePinGuard({ fails: 0, lockUntil: 0 }); } catch (_) {}
  try { localStorage.removeItem('ledgerly_pin_fails'); localStorage.removeItem('ledgerly_pin_lock'); } catch (_) {}
  if (typeof document !== 'undefined') clearPinGuardUI();
}

// Estado da tela de bloqueio e do auto-bloqueio
let pendingVaultUnlock = null; // { rawCentral, rawDaily, meta, resolve }
let unlockedVaultOnStartup = false;
let bioPromptInFlight = false;
let autoLockInitialized = false;
let lastActivityTs = Date.now();
let lastActivityStamp = 0;

function isAppLockConfigured() {
  return getSetting('security_enabled') === '1' && Boolean(getSetting('security_pin_hash'));
}

function getAutoLockMinutes() {
  const raw = getSetting('security_autolock_min');
  if (raw === null || raw === '') return isAppLockConfigured() ? 5 : 0;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function isLockOnHideEnabled() {
  return getSetting('security_lock_on_hide') === '1';
}

function isBlurOnHideEnabled() {
  const raw = getSetting('security_blur_on_hide');
  if (raw === null || raw === '') return true;
  return raw === '1';
}

function setPrivacyCurtainVisible(visible) {
  const curtain = document.getElementById('privacyCurtain');
  if (!curtain) return;
  curtain.classList.toggle('hidden', !visible);
}

// =========================================================================
// 2. GESTÃO DE PIN, BIOMETRIA, CRIPTOGRAFIA LOCAL E AUTO-BLOQUEIO
// =========================================================================
export async function handlePinManagementSubmit(event) {
  event.preventDefault();
  const existingPinHash = getSetting('security_pin_hash');
  const currentPinTyped = document.getElementById('currentPinInput').value.trim();
  const newPin = document.getElementById('newPinInput').value.trim();
  const confirmNewPin = document.getElementById('confirmNewPinInput').value.trim();

  if (existingPinHash) {
    if (!currentPinTyped) {
      showToast('Informe seu PIN atual para poder alterá-lo.', 'error');
      document.getElementById('currentPinInput').focus();
      return;
    }
    if (!(await verifyPin(currentPinTyped, existingPinHash))) {
      showToast('PIN atual incorreto! Alteração não autorizada.', 'error');
      document.getElementById('currentPinInput').focus();
      return;
    }
  }

  if (newPin.length < 4) {
    showToast('O novo PIN deve conter pelo menos 4 dígitos.', 'error');
    return;
  }

  if (newPin !== confirmNewPin) {
    showToast('A confirmação do novo PIN não confere. Digite valores iguais.', 'error');
    document.getElementById('confirmNewPinInput').focus();
    return;
  }

  // Se o cofre local estiver criptografado, re-envelopa a DEK com o novo PIN antes de persistir
  if (existingPinHash && isLocalVaultActive()) {
    try {
      await rewrapVaultForNewPin(currentPinTyped, newPin);
    } catch (err) {
      console.error('Falha ao atualizar cofre local com o novo PIN:', err);
      showToast('Não foi possível re-criptografar a chave do cofre local.', 'error');
      return;
    }
  }

  const newHash = await hashPin(newPin);
  await setSetting('security_enabled', '1');
  await setSetting('security_pin_hash', newHash);
  if (getSetting('security_autolock_min') === null) {
    await setSetting('security_autolock_min', '5', { suppressSync: true });
  }
  if (getSetting('security_blur_on_hide') === null) {
    await setSetting('security_blur_on_hide', '1', { suppressSync: true });
  }

  document.getElementById('currentPinInput').value = '';
  document.getElementById('newPinInput').value = '';
  document.getElementById('confirmNewPinInput').value = '';

  lastActivityTs = Date.now();
  updateSecurityUIState();
  showToast(existingPinHash ? 'PIN alterado com sucesso!' : 'PIN de segurança criado e ativado!', 'success');
}

export async function toggleSmartphoneBiometrics() {
  const pinHash = getSetting('security_pin_hash');
  if (!pinHash) {
    showToast('Cadastre primeiro um PIN acima antes de ativar a biometria.', 'error');
    return;
  }

  const currentBio = getSetting('biometrics_enabled') === '1';
  if (currentBio) {
    await setSetting('biometrics_enabled', '0');
    await syncVaultBiometrics({ bioEnabled: false, bioCredId: '' });
    updateSecurityUIState();
    showToast('Biometria do smartphone desativada.', 'info');
    return;
  }

  if (isNativeApp()) {
    if (!(await nativeBiometryAvailable())) {
      showToast('Nenhuma biometria cadastrada neste aparelho. Cadastre uma nas configurações do Android.', 'error');
      return;
    }
    if (!(await nativeBiometricAuthenticate('Confirme para ativar a biometria'))) {
      showToast('Biometria não confirmada.', 'info');
      return;
    }
    await setSetting('biometrics_cred_id', 'native');
    await setSetting('biometrics_enabled', '1');
    await syncVaultBiometrics({ bioEnabled: true, bioCredId: 'native' });
    updateSecurityUIState();
    showToast('Biometria / Segurança do Smartphone vinculada com sucesso!', 'success');
    return;
  }

  if (!window.PublicKeyCredential) {
    showToast('Seu navegador atual não suporta WebAuthn Biométrico.', 'error');
    return;
  }

  try {
    const challenge = new Uint8Array(32);
    crypto.getRandomValues(challenge);
    const userId = new Uint8Array(16);
    crypto.getRandomValues(userId);

    const credential = await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: 'Ledgerly Pro' },
        user: {
          id: userId,
          name: 'investidor@ledgerly.local',
          displayName: 'Investidor'
        },
        pubKeyCredParams: [{ alg: -7, type: 'public-key' }, { alg: -257, type: 'public-key' }],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required'
        },
        timeout: 60000
      }
    });

    if (credential && credential.rawId) {
      const credIdBase64 = arrayBufferToBase64(credential.rawId);
      await setSetting('biometrics_cred_id', credIdBase64);
      await setSetting('biometrics_enabled', '1');
      await syncVaultBiometrics({ bioEnabled: true, bioCredId: credIdBase64 });
      updateSecurityUIState();
      showToast('Biometria / Segurança do Smartphone vinculada com sucesso!', 'success');
    }
  } catch (err) {
    console.warn('WebAuthn registro:', err);
    showToast('Não foi possível registrar biometria neste ambiente (use HTTPS ou tela instalada).', 'error');
  }
}

export async function toggleLocalEncryption() {
  const pinHash = getSetting('security_pin_hash');
  if (!pinHash || getSetting('security_enabled') !== '1') {
    showToast('Crie e ative um PIN primeiro para criptografar os bancos no aparelho.', 'info');
    document.getElementById('newPinInput')?.focus();
    return;
  }

  if (isLocalVaultActive()) {
    openConfirmDialog({
      title: 'Desativar criptografia local?',
      message: 'Os bancos central.db e daily.db voltarão a ficar sem criptografia no armazenamento local deste aparelho. Digite seu PIN para confirmar:',
      requirePin: true,
      onConfirm: async () => {
        await waitForPendingPersist();
        const vaultSnap = suspendLocalVault();
        try {
          await persistSQLiteToIndexedDB({ suppressSync: true });
          await clearLocalVault();
          updateSecurityUIState();
          showToast('Criptografia local desativada. Dados regravados normalmente.', 'info');
        } catch (err) {
          restoreLocalVault(vaultSnap);
          console.error('Erro ao desativar criptografia local:', err);
          showToast('Não foi possível desativar a criptografia local. A proteção foi mantida.', 'error');
        }
      }
    });
    return;
  }

  const res = await ledgerlyModal({
    title: 'Ativar criptografia no aparelho',
    message: 'central.db e daily.db serão cifrados com AES-256-GCM no IndexedDB usando chave vinculada ao seu PIN.\n\nDica de segurança: um PIN de 4 dígitos protege contra leitura casual, mas recomendamos 6 ou mais dígitos para maior resistência caso o banco seja copiado. Sem o PIN (ou biometria ativa), os dados locais não podem ser lidos — mantenha o Google Drive ou um backup .lgp atualizado.\n\nDigite seu PIN atual para ativar:',
    password: 1,
    passwordPlaceholder: 'Digite seu PIN atual',
    minLength: 4,
    inputMode: 'numeric',
    buttons: [
      { label: 'Ativar criptografia local', value: 'enable', primary: true, needsPw: true },
      { label: 'Cancelar', value: 'cancel' }
    ]
  });

  if (res.value !== 'enable') return;
  const typedPin = String(res.pw || '').trim();
  if (!(await verifyPin(typedPin, pinHash))) {
    showToast('PIN incorreto! Criptografia local não ativada.', 'error');
    return;
  }

  try {
    await waitForPendingPersist();
    const bioEnabled = getSetting('biometrics_enabled') === '1';
    const bioCredId = getSetting('biometrics_cred_id') || '';
    await enableLocalVaultWithPin(typedPin, { bioEnabled, bioCredId });
    await persistSQLiteToIndexedDB({ suppressSync: true });
    updateSecurityUIState();
    showToast(
      typedPin.length < 6
        ? 'Cofre local ativado! Dica: use um PIN de 6+ dígitos para maior resistência offline.'
        : 'Bancos locais criptografados com AES-256-GCM!',
      'success'
    );
  } catch (err) {
    console.error('Erro ao ativar criptografia local:', err);
    await clearLocalVault().catch(() => {});
    showToast('Falha ao ativar criptografia local: ' + ((err && err.message) || err), 'error');
  }
}

export async function handleAutoLockTimeoutChange(value) {
  if (!isAppLockConfigured()) {
    showToast('Ative um PIN primeiro para configurar o auto-bloqueio.', 'info');
    updateSecurityUIState();
    return;
  }
  const minutes = Math.max(0, Number(value) || 0);
  await setSetting('security_autolock_min', String(minutes), { suppressSync: true });
  lastActivityTs = Date.now();
  updateSecurityUIState();
  showToast(minutes > 0 ? `Auto-bloqueio definido para ${minutes} min de inatividade.` : 'Auto-bloqueio por inatividade desativado.', 'info');
}

export async function toggleLockOnHide(checked) {
  if (!isAppLockConfigured()) {
    showToast('Ative um PIN primeiro para usar o bloqueio ao sair.', 'info');
    updateSecurityUIState();
    return;
  }
  await setSetting('security_lock_on_hide', checked ? '1' : '0', { suppressSync: true });
  updateSecurityUIState();
  showToast(checked ? 'App será bloqueado ao ir para segundo plano.' : 'Bloqueio imediato ao sair desativado.', 'info');
}

function isAllowCaptureEnabled() {
  return getSetting('security_allow_capture') === '1';   // padrão: capturas bloqueadas
}

function syncNativePrivacyScreenState() {
  if (!isNativeApp() || !db) return;
  const shouldHide = isBlurOnHideEnabled() && (isAppLockConfigured() || getSetting('security_blur_on_hide') === '1');
  if (shouldHide && !isAllowCaptureEnabled()) {
    // FLAG_SECURE: oculta no seletor de apps e bloqueia capturas/gravação de tela.
    nativeSetPrivacyScreen(true);
    nativeSetRecentsHidden(true);
  } else {
    // Sem FLAG_SECURE (capturas liberadas). No Android 13+ só a miniatura do seletor de apps continua oculta.
    nativeSetPrivacyScreen(false);
    nativeSetRecentsHidden(shouldHide);
  }
}

export async function toggleAllowCapture(checked) {
  await setSetting('security_allow_capture', checked ? '1' : '0', { suppressSync: true });
  syncNativePrivacyScreenState();
  updateSecurityUIState();
  showToast(checked ? 'Capturas de tela permitidas.' : 'Capturas de tela bloqueadas.', 'info');
}

export async function toggleBlurOnHide(checked) {
  await setSetting('security_blur_on_hide', checked ? '1' : '0', { suppressSync: true });
  syncNativePrivacyScreenState();
  updateSecurityUIState();
  showToast(checked ? 'Tela será ocultada ao alternar de aplicativo.' : 'Ocultação de tela em segundo plano desativada.', 'info');
}

export async function disableAppSecurity() {
  openConfirmDialog({
    title: 'Desativar Bloqueio por PIN',
    message: isLocalVaultActive()
      ? 'Digite seu PIN atual para remover a proteção por PIN e descriptografar os bancos locais neste aparelho:'
      : 'Digite seu PIN atual para remover a proteção ao abrir o aplicativo:',
    requirePin: true,
    onConfirm: async () => {
      await waitForPendingPersist();
      const vaultSnap = suspendLocalVault();
      try {
        await setSettingsBatch([
          ['security_enabled', '0'],
          ['security_pin_hash', ''],
          ['biometrics_enabled', '0'],
          ['security_lock_on_hide', '0']
        ]);
        if (vaultSnap) {
          await clearLocalVault();
        }
        updateSecurityUIState();
        showToast('Bloqueio por PIN e criptografia local desativados.', 'info');
      } catch (err) {
        restoreLocalVault(vaultSnap);
        console.error('Erro ao desativar bloqueio por PIN:', err);
        showToast('Não foi possível desativar o bloqueio. Seus dados continuam protegidos.', 'error');
      }
    }
  });
}

export function updateSecurityUIState() {
  const hasPin = Boolean(getSetting('security_pin_hash'));
  const enabled = getSetting('security_enabled') === '1' && hasPin;
  const bioEnabled = getSetting('biometrics_enabled') === '1';
  const vaultOn = isLocalVaultActive();
  const autoMin = getAutoLockMinutes();
  const lockOnHide = isLockOnHideEnabled();
  const blurOnHide = isBlurOnHideEnabled();
  const lastBackup = getSetting('ultimo_backup') || 'Nunca';

  const pill = document.getElementById('securityStatusPill');
  const disableBtn = document.getElementById('disableSecurityBtn');
  const bioBtn = document.getElementById('biometricToggleBtn');
  const currentPinWrapper = document.getElementById('currentPinFieldWrapper');
  const pinFormTitle = document.getElementById('pinFormTitle');
  const savePinBtn = document.getElementById('savePinSubmitBtn');

  if (enabled) {
    if (pill) {
      pill.textContent = bioEnabled ? 'PIN + Biometria Ativos' : 'PIN Ativo';
      pill.className = 'self-start sm:self-center text-[11px] font-mono px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 shrink-0';
    }
    if (disableBtn) disableBtn.classList.remove('hidden');
    if (currentPinWrapper) currentPinWrapper.classList.remove('hidden');
    if (pinFormTitle) pinFormTitle.textContent = 'Alterar PIN Existente (Exige PIN Atual)';
    if (savePinBtn) savePinBtn.textContent = 'Confirmar e Alterar PIN';
  } else {
    if (pill) {
      pill.textContent = 'Desativado';
      pill.className = 'self-start sm:self-center text-[11px] font-mono px-2.5 py-1 rounded-full bg-slate-800 text-slate-400 shrink-0';
    }
    if (disableBtn) disableBtn.classList.add('hidden');
    if (currentPinWrapper) currentPinWrapper.classList.add('hidden');
    if (pinFormTitle) pinFormTitle.textContent = 'Criar PIN de Segurança';
    if (savePinBtn) savePinBtn.textContent = 'Salvar e Ativar PIN';
  }

  if (bioBtn) {
    if (bioEnabled) {
      bioBtn.textContent = 'Biometria Ativa (Desativar)';
      bioBtn.className = 'self-start sm:self-center px-3.5 py-2 rounded-xl bg-emerald-500/20 text-emerald-300 text-xs font-bold border border-emerald-500/40 transition shrink-0';
    } else {
      bioBtn.textContent = 'Ativar Biometria do Celular';
      bioBtn.className = 'self-start sm:self-center px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 transition shrink-0';
    }
  }

  // Criptografia local em repouso
  const vaultPill = document.getElementById('localVaultStatusPill');
  const vaultBtn = document.getElementById('localVaultToggleBtn');
  if (vaultPill) {
    vaultPill.textContent = vaultOn ? 'AES-256-GCM Ativo' : 'Em claro';
    vaultPill.className = vaultOn
      ? 'text-[11px] font-mono px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 shrink-0'
      : 'text-[11px] font-mono px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0';
  }
  if (vaultBtn) {
    vaultBtn.textContent = vaultOn ? 'Desativar criptografia local' : 'Ativar criptografia local';
    vaultBtn.className = vaultOn
      ? 'w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition'
      : 'w-full sm:w-auto px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition';
  }

  // Auto-bloqueio e proteção em segundo plano
  const autoSelect = document.getElementById('autoLockTimeoutSelect');
  if (autoSelect) {
    autoSelect.value = String(autoMin);
    autoSelect.disabled = !enabled;
  }
  const lockHideCb = document.getElementById('lockOnHideCheckbox');
  if (lockHideCb) {
    lockHideCb.checked = enabled && lockOnHide;
    lockHideCb.disabled = !enabled;
  }
  const blurHideCb = document.getElementById('blurOnHideCheckbox');
  if (blurHideCb) {
    blurHideCb.checked = blurOnHide;
  }
  const allowCaptureRow = document.getElementById('allowCaptureRow');
  const allowCaptureCb = document.getElementById('allowCaptureCheckbox');
  if (allowCaptureRow) allowCaptureRow.classList.toggle('hidden', !isNativeApp());   // só existe no APK
  if (allowCaptureCb) {
    allowCaptureCb.checked = isAllowCaptureEnabled();
    allowCaptureCb.disabled = !blurOnHide;   // sem "Ocultar tela", nada é bloqueado
  }
  syncNativePrivacyScreenState();

  // Resumo da Central de Segurança
  const levelEl = document.getElementById('securityLevelBadge');
  const sumPin = document.getElementById('secSummaryPin');
  const sumVault = document.getElementById('secSummaryVault');
  const sumAuto = document.getElementById('secSummaryAutoLock');
  const sumBkp = document.getElementById('secSummaryBackup');
  const levelScore = (enabled ? 1 : 0) + (bioEnabled ? 1 : 0) + (vaultOn ? 2 : 0) + (enabled && (autoMin > 0 || lockOnHide) ? 1 : 0);

  if (levelEl) {
    if (levelScore >= 4) {
      levelEl.textContent = 'Proteção Completa';
      levelEl.className = 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 whitespace-nowrap shrink-0';
    } else if (levelScore >= 2) {
      levelEl.textContent = 'Proteção Intermediária';
      levelEl.className = 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 whitespace-nowrap shrink-0';
    } else if (enabled) {
      levelEl.textContent = 'Proteção Básica';
      levelEl.className = 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30 whitespace-nowrap shrink-0';
    } else {
      levelEl.textContent = 'Sem bloqueio';
      levelEl.className = 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-800 text-slate-400 whitespace-nowrap shrink-0';
    }
  }
  if (sumPin) sumPin.textContent = enabled ? (bioEnabled ? 'PIN + Biometria' : 'Somente PIN') : 'Desativado';
  if (sumVault) sumVault.textContent = vaultOn ? 'AES-256-GCM (cifrado)' : 'Sem criptografia local';
  if (sumAuto) {
    sumAuto.textContent = !enabled
      ? 'Requer PIN ativo'
      : lockOnHide
        ? (autoMin > 0 ? `Ao sair · ${autoMin} min` : 'Ao sair do app')
        : (autoMin > 0 ? `${autoMin} min de inatividade` : 'Desativado');
  }
  if (sumBkp) sumBkp.textContent = lastBackup;
}

// =========================================================================
// 3. TELA DE BLOQUEIO (NORMAL + DESBLOQUEIO DO COFRE CRIPTOGRAFADO NO STARTUP)
// =========================================================================
export function checkLockScreenOnStartup() {
  if (unlockedVaultOnStartup) {
    unlockedVaultOnStartup = false;
    return;
  }
  if (isAppLockConfigured()) {
    showLockScreen({ autoPromptBio: true });
  }
}

export function lockAppNow({ silent = false } = {}) {
  const hasPin = Boolean(getSetting('security_pin_hash'));
  if (!hasPin) {
    if (!silent) {
      switchTab('seguranca');
      showToast('Crie um PIN primeiro na Central de Segurança para bloquear o aplicativo.', 'info');
      document.getElementById('newPinInput')?.focus();
    }
    return;
  }
  showLockScreen({ autoPromptBio: !silent });
}

export async function unlockLocalVaultOnStartup({ rawCentral, rawDaily }) {
  const meta = await loadVaultMeta();
  const canBio = Boolean(meta && meta.bioEnabled && meta.bioCredId && await hasVaultBioKey());

  return new Promise(resolve => {
    pendingVaultUnlock = { rawCentral, rawDaily, meta, resolve };
    showLockScreen({
      autoPromptBio: canBio,
      vaultMode: true,
      forceBio: canBio
    });
  });
}

function showLockScreen({ autoPromptBio = true, vaultMode = false, forceBio = null } = {}) {
  const lockScreen = document.getElementById('lockScreen');
  const bioContainer = document.getElementById('biometricUnlockContainer');
  const unlockForm = document.getElementById('unlockForm');
  const subtitle = document.getElementById('lockScreenSubtitle');
  const resetWrap = document.getElementById('lockScreenResetWrap');
  const pinInput = document.getElementById('unlockPinInput');
  const errEl = document.getElementById('unlockErrorMsg');

  const bioAvailable = forceBio !== null
    ? forceBio
    : (getSetting('biometrics_enabled') === '1' && Boolean(getSetting('biometrics_cred_id')));

  if (pinInput) pinInput.value = '';
  if (errEl) errEl.classList.add('hidden');
  if (resetWrap) resetWrap.classList.toggle('hidden', !vaultMode);

  if (bioAvailable) {
    unlockForm.classList.add('hidden');
    bioContainer.classList.remove('hidden');
    subtitle.textContent = vaultMode
      ? 'Banco local criptografado. Confirme sua biometria ou use seu PIN.'
      : 'Confirme sua identidade usando a biometria do smartphone.';
  } else {
    unlockForm.classList.remove('hidden');
    bioContainer.classList.add('hidden');
    subtitle.textContent = vaultMode
      ? 'Banco local criptografado. Digite seu PIN para descriptografar sua carteira.'
      : 'Digite seu PIN para acessar sua carteira.';
  }

  lockScreen.classList.remove('hidden');
  renderPinGuardUI();
  if (window.lucide) lucide.createIcons();

  if (bioAvailable && autoPromptBio && !document.hidden) {
    setTimeout(() => triggerBiometricUnlock(), 250);
  }
}

export function switchLockScreenToPin() {
  const bioContainer = document.getElementById('biometricUnlockContainer');
  const unlockForm = document.getElementById('unlockForm');
  const subtitle = document.getElementById('lockScreenSubtitle');
  if (bioContainer) bioContainer.classList.add('hidden');
  if (unlockForm) unlockForm.classList.remove('hidden');
  if (subtitle) {
    subtitle.textContent = pendingVaultUnlock
      ? 'Digite seu PIN para descriptografar os bancos locais.'
      : 'Digite seu PIN para acessar sua carteira.';
  }
  renderPinGuardUI();
  document.getElementById('unlockPinInput')?.focus();
}

function showUnlockError(msg) {
  const errEl = document.getElementById('unlockErrorMsg');
  const card = document.getElementById('lockScreenCard');
  if (errEl) {
    if (msg) errEl.textContent = msg;
    errEl.classList.remove('hidden');
  }
  const pinInput = document.getElementById('unlockPinInput');
  if (pinInput) pinInput.value = '';
  if (card) {
    card.classList.remove('shake-error');
    void card.offsetWidth;
    card.classList.add('shake-error');
  }
}

export async function handleUnlockWithPin(event) {
  event.preventDefault();
  const typed = document.getElementById('unlockPinInput').value.trim();
  const lockLeft = await pinLockRemaining();
  if (lockLeft > 0) {
    showToast(`Muitas tentativas. Aguarde ${formatPinClock(lockLeft)}.`, 'error');
    renderPinGuardUI();
    return;
  }

  // Caso 1: desbloqueio inicial do cofre local criptografado (SQLite ainda não aberto)
  if (pendingVaultUnlock) {
    const ctx = pendingVaultUnlock;
    try {
      await unlockVaultWithPin(typed);
      await finishInitEncryptedSQLite(ctx.rawCentral, ctx.rawDaily);
      await pinResetFails();
      pendingVaultUnlock = null;
      unlockedVaultOnStartup = true;
      lastActivityTs = Date.now();
      document.getElementById('lockScreen').classList.add('hidden');
      document.getElementById('unlockErrorMsg').classList.add('hidden');
      showToast('Cofre local descriptografado!', 'success');
      ctx.resolve();
    } catch (err) {
      if (err && err.wrongPassword) {
        await pinRegisterFail();
        await reportWrongPin();
      } else {
        console.error('Erro ao abrir banco criptografado:', err);
        showUnlockError('Não foi possível abrir o cofre local.');
      }
    }
    return;
  }

  // Caso 2: desbloqueio da sessão normal
  if (await verifyPin(typed, getSetting('security_pin_hash'))) {
    await pinResetFails();
    lastActivityTs = Date.now();
    document.getElementById('lockScreen').classList.add('hidden');
    document.getElementById('unlockErrorMsg').classList.add('hidden');
    showToast('App desbloqueado!', 'success');
  } else {
    await pinRegisterFail();
    await reportWrongPin();
  }
}

export async function triggerBiometricUnlock() {
  if (bioPromptInFlight) return;
  const credentialIdBase64 = pendingVaultUnlock
    ? (pendingVaultUnlock.meta?.bioCredId || '')
    : getSetting('biometrics_cred_id');

  if (!credentialIdBase64) {
    showToast('Biometria não cadastrada neste aparelho. Use seu PIN.', 'info');
    switchLockScreenToPin();
    return;
  }

  bioPromptInFlight = true;
  try {
    let assertion;
    if (isNativeApp()) {
      assertion = await nativeBiometricAuthenticate('Desbloquear o Ledgerly Pro');
    } else {
      const challenge = new Uint8Array(32);
      crypto.getRandomValues(challenge);
      const binaryId = atob(credentialIdBase64);
      const credentialId = Uint8Array.from(binaryId, char => char.charCodeAt(0));

      assertion = await navigator.credentials.get({
        publicKey: {
          challenge,
          allowCredentials: [{ type: 'public-key', id: credentialId }],
          userVerification: 'required',
          timeout: 60000
        }
      });
    }

    if (!assertion) {
      const subtitle = document.getElementById('lockScreenSubtitle');
      if (subtitle) subtitle.textContent = 'Biometria não concluída. Tente novamente ou toque em “Usar PIN”.';
      return;
    }

    if (pendingVaultUnlock) {
      const ctx = pendingVaultUnlock;
      const unlocked = await unlockVaultWithBioKey();
      if (!unlocked) {
        showToast('Chave biométrica indisponível neste navegador. Digite seu PIN.', 'info');
        switchLockScreenToPin();
        return;
      }
      await finishInitEncryptedSQLite(ctx.rawCentral, ctx.rawDaily);
      await pinResetFails();
      pendingVaultUnlock = null;
      unlockedVaultOnStartup = true;
      lastActivityTs = Date.now();
      document.getElementById('lockScreen').classList.add('hidden');
      showToast('Cofre desbloqueado via Biometria!', 'success');
      ctx.resolve();
      return;
    }

    lastActivityTs = Date.now();
    document.getElementById('lockScreen').classList.add('hidden');
    showToast('Desbloqueado via Biometria do Smartphone!', 'success');
  } catch (err) {
    console.warn('Biometria cancelada ou indisponível:', err);
    const subtitle = document.getElementById('lockScreenSubtitle');
    if (subtitle) {
      subtitle.textContent = 'Biometria não concluída. Tente novamente ou toque em “Usar PIN”.';
    }
  } finally {
    bioPromptInFlight = false;
  }
}

export async function requestEmergencyVaultReset() {
  const res = await ledgerlyModal({
    title: 'Esqueceu seu PIN?',
    message: 'Como o banco local está criptografado com AES-256-GCM, não é possível recuperar o PIN.\n\nResetar o armazenamento local apaga os dados DESTE aparelho para permitir recomeçar ou restaurar seu backup do Google Drive / arquivo .lgp.',
    buttons: [
      { label: 'Apagar dados locais e reiniciar', value: 'reset', primary: false },
      { label: 'Voltar', value: 'cancel', primary: true }
    ]
  });
  if (res.value !== 'reset') return;
  await emergencyResetLocalStorage();
  showToast('Armazenamento local limpo. Reiniciando…', 'info');
  setTimeout(() => location.reload(), 600);
}

// =========================================================================
// 4. MONITORAMENTO DE INATIVIDADE E SEGUNDO PLANO (visibilitychange)
// =========================================================================
export function initAutoLockWatchers() {
  if (autoLockInitialized) return;
  autoLockInitialized = true;

  const markActivity = () => {
    const now = Date.now();
    if (now - lastActivityStamp < 2000) return;
    lastActivityStamp = now;
    const lockEl = document.getElementById('lockScreen');
    if (lockEl && lockEl.classList.contains('hidden')) {
      lastActivityTs = now;
    }
  };

  ['pointerdown', 'keydown', 'touchstart'].forEach(ev => {
    window.addEventListener(ev, markActivity, { passive: true });
  });

  setInterval(() => {
    if (isAppExited || !db || pendingVaultUnlock || document.hidden) return;
    if (!isAppLockConfigured()) return;
    const lockEl = document.getElementById('lockScreen');
    if (!lockEl || !lockEl.classList.contains('hidden')) return;
    const mins = getAutoLockMinutes();
    if (mins > 0 && Date.now() - lastActivityTs >= mins * 60000) {
      showLockScreen({ autoPromptBio: false });
    }
  }, 15000);

  let appCurrentlyHidden = Boolean(document.hidden);

  const handleAppHiddenState = (hidden) => {
    const nextHidden = Boolean(hidden);
    if (nextHidden === appCurrentlyHidden) return;
    appCurrentlyHidden = nextHidden;

    if (isAppExited || !db || pendingVaultUnlock) return;
    const configured = isAppLockConfigured();

    if (nextHidden) {
      if (isBlurOnHideEnabled() && (configured || getSetting('security_blur_on_hide') === '1')) {
        setPrivacyCurtainVisible(true);
      }
      if (configured && isLockOnHideEnabled()) {
        const lockEl = document.getElementById('lockScreen');
        if (lockEl && lockEl.classList.contains('hidden')) {
          showLockScreen({ autoPromptBio: false });
        }
      }
      return;
    }

    // Voltou para o primeiro plano
    setPrivacyCurtainVisible(false);
    if (!configured) return;
    const lockEl = document.getElementById('lockScreen');
    const isLocked = lockEl && !lockEl.classList.contains('hidden');
    if (isLocked) {
      const bioContainer = document.getElementById('biometricUnlockContainer');
      if (bioContainer && !bioContainer.classList.contains('hidden')) {
        setTimeout(() => triggerBiometricUnlock(), 250);
      }
      return;
    }

    const mins = getAutoLockMinutes();
    if (mins > 0 && Date.now() - lastActivityTs >= mins * 60000) {
      showLockScreen({ autoPromptBio: true });
    }
  };

  document.addEventListener('visibilitychange', () => {
    handleAppHiddenState(document.hidden);
  });

  if (isNativeApp()) {
    nativeAddAppStateListener(isActive => handleAppHiddenState(!isActive));
  }
}

registerPinVerifier(pin => verifyPin(pin, getSetting('security_pin_hash')));

// =========================================================================
// 5. ENCERRAMENTO SEGURO DO APLICATIVO (MENU -> SAIR)
// =========================================================================
const pauseMs = ms => new Promise(resolve => setTimeout(resolve, ms));

function renderExitSteps(steps) {
  const list = document.getElementById('exitStepsList');
  if (!list) return;
  list.textContent = '';
  steps.forEach(step => {
    const li = document.createElement('li');
    li.className = 'flex items-center gap-3 p-3 rounded-xl bg-slate-900/90 border ' + (
      step.status === 'done'
        ? 'border-emerald-500/30'
        : step.status === 'active'
          ? 'border-indigo-500/40'
          : 'border-slate-800'
    );
    const icon = document.createElement('i');
    if (step.status === 'done') {
      icon.setAttribute('data-lucide', 'check-circle-2');
      icon.className = 'w-4 h-4 text-emerald-400 shrink-0';
    } else if (step.status === 'active') {
      icon.setAttribute('data-lucide', 'loader-2');
      icon.className = 'w-4 h-4 text-indigo-300 shrink-0 animate-spin';
    } else {
      icon.setAttribute('data-lucide', 'clock');
      icon.className = 'w-4 h-4 text-slate-500 shrink-0';
    }
    const label = document.createElement('span');
    label.className = 'text-xs font-medium text-left ' + (
      step.status === 'done'
        ? 'text-emerald-300'
        : step.status === 'active'
          ? 'text-white'
          : 'text-slate-400'
    );
    label.textContent = step.label;
    li.append(icon, label);
    list.appendChild(li);
  });
  if (window.lucide) lucide.createIcons();
}

export function requestExitApp() {
  if (isAppExited) return;
  toggleSideMenu(false);
  const hasOpenDb = Boolean(db || dailyDb);
  const vaultOn = isLocalVaultActive();
  const pinOn = hasOpenDb && isAppLockConfigured();
  const detail = !hasOpenDb
    ? 'Deseja encerrar o Ledgerly Pro agora?'
    : vaultOn
      ? 'O aplicativo salvará alterações pendentes, removerá a chave do cofre e os bancos da memória e encerrará a sessão com segurança.'
      : pinOn
        ? 'O aplicativo salvará alterações pendentes, bloqueará o acesso e encerrará a sessão com segurança.'
        : 'O aplicativo salvará alterações pendentes, ocultará os valores da tela e encerrará a sessão com segurança.';

  openConfirmDialog({
    title: 'Sair do Ledgerly Pro?',
    message: detail,
    requirePin: false,
    onConfirm: () => executeSafeAppExit()
  });
}

async function executeSafeAppExit() {
  if (isAppExited) return;
  // Bloqueia imediatamente novas gravações e impede que sincronizações/cotações em voo
  // reabram ou regravem o banco durante o encerramento; gravações já enfileiradas antes
  // deste ponto concluem criptografadas em waitForPendingPersist() na Etapa 1.
  setIsAppExited(true);
  const overlay = document.getElementById('exitAppOverlay');
  const titleEl = document.getElementById('exitAppTitle');
  const subEl = document.getElementById('exitAppSubtitle');
  const actionsWrap = document.getElementById('exitAppActions');
  const vaultOn = isLocalVaultActive();
  const pinOn = Boolean(db) && isAppLockConfigured();

  const steps = [
    { label: 'Salvando alterações pendentes no aparelho…', status: 'active' },
    {
      label: vaultOn
        ? 'Removendo chave do cofre e bancos da memória…'
        : pinOn
          ? 'Bloqueando acesso e fechando bancos em memória…'
          : 'Ocultando valores e fechando bancos em memória…',
      status: 'pending'
    },
    { label: 'Encerrando o aplicativo…', status: 'pending' }
  ];

  if (titleEl) titleEl.textContent = 'Finalizando Ledgerly Pro';
  if (subEl) subEl.textContent = 'Aguarde enquanto seus dados são salvos e protegidos.';
  if (actionsWrap) actionsWrap.classList.add('hidden');
  if (overlay) overlay.classList.remove('hidden');
  renderExitSteps(steps);

  // Etapa 1: garante que nenhuma gravação pendente no IndexedDB seja interrompida
  try {
    await waitForPendingPersist();
  } catch (err) {
    console.warn('Aviso ao aguardar gravações antes de sair:', err);
  }
  await pauseMs(220);
  steps[0].label = 'Dados locais salvos com segurança';
  steps[0].status = 'done';
  steps[1].status = 'active';
  renderExitSteps(steps);

  // Etapa 2: limpa chave criptográfica da RAM, fecha bancos em memória e oculta valores
  setIsPrivacyMode(true);
  if (vaultOn) {
    suspendLocalVault();
  }
  try { db?.close(); } catch (_) {}
  try { dailyDb?.close(); } catch (_) {}
  setDb(null);
  setDailyDb(null);
  await pauseMs(260);
  steps[1].label = vaultOn
    ? 'Chave criptográfica e bancos removidos da memória'
    : pinOn
      ? 'Sessão bloqueada e bancos removidos da memória'
      : 'Valores ocultados e bancos removidos da memória';
  steps[1].status = 'done';
  steps[2].status = 'active';
  renderExitSteps(steps);

  // Etapa 3: recua somente as entradas internas desta sessão (mesmo documento, sem recarregar)
  // e tenta fechar o PWA. Nunca avança para trás além da raiz do documento, pois em PWAs com
  // histórico anterior isso faria o navegador recarregar o app e reabrir a tela de bloqueio.
  await pauseMs(220);
  // App Android (Capacitor): fecha a Activity de verdade. No PWA isso não é possível.
  if (await nativeExitApp()) {
    await pauseMs(400);
  }
  rewindSameDocumentHistory();
  try { window.close(); } catch (_) {}
  await pauseMs(300);

  steps[2].label = 'Sessão encerrada com segurança';
  steps[2].status = 'done';
  renderExitSteps(steps);

  if (titleEl) titleEl.textContent = 'Sessão encerrada';
  if (subEl) subEl.textContent = 'Tudo salvo e protegido. Toque em Voltar do Android para fechar o aplicativo ou use o botão abaixo para entrar novamente.';
  if (actionsWrap) actionsWrap.classList.remove('hidden');
}

export function reopenExitedApp() {
  try {
    const cleanUrl = location.href.split('#')[0];
    location.replace(cleanUrl);
  } catch (_) {
    location.reload();
  }
}

