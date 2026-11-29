// Criptografia em repouso (AES-256-GCM) para os bancos SQLite locais no IndexedDB.
// Usa arquitetura de envelope (DEK aleatória + KEK derivada do PIN via PBKDF2-SHA256 310k iterações)
// e suporta opcionalmente chave não-exportável vinculada à biometria WebAuthn deste aparelho.

import { deriveSyncKey, openDb, sealDb } from './encryption.js';
import { IDB_NAME, IDB_STORE } from '../core/state.js';

export const VAULT_META_KEY = 'local_vault_meta_v1';
export const VAULT_BIO_KEY = 'local_vault_bio_key_v1';

let activeVaultKey = null; // CryptoKey (AES-256-GCM, extractable: false) em RAM
let activeVaultSalt = null; // Uint8Array(16)

function openVaultIdb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = e => {
      const idb = e.target.result;
      if (!idb.objectStoreNames.contains(IDB_STORE)) {
        idb.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = e => resolve(e.target.result);
    req.onerror = e => reject(e.target.error);
  });
}

async function vaultIdbOp(mode, key, value) {
  const idb = await openVaultIdb();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(IDB_STORE, mode === 'get' ? 'readonly' : 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    const req = mode === 'get'
      ? store.get(key)
      : mode === 'put'
        ? store.put(value, key)
        : store.delete(key);
    tx.oncomplete = () => {
      idb.close();
      resolve(mode === 'get' ? (req.result || null) : undefined);
    };
    tx.onerror = () => { idb.close(); reject(tx.error || req.error); };
    tx.onabort = () => { idb.close(); reject(tx.error || new Error('Transação do cofre local abortada.')); };
  });
}

export function isSealedBytes(bytes) {
  if (!bytes) return false;
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.byteLength < 36) return false;
  return u8[0] === 0x4C && u8[1] === 0x47 && u8[2] === 0x59 && (u8[3] === 0x31 || u8[3] === 0x30); // LGY1 / LGY0
}

export function isLocalVaultActive() {
  return Boolean(activeVaultKey && activeVaultSalt);
}

export function getVaultCryptoContext() {
  if (!activeVaultKey || !activeVaultSalt) return null;
  return { key: activeVaultKey, salt: activeVaultSalt };
}

export async function loadVaultMeta() {
  try {
    return await vaultIdbOp('get', VAULT_META_KEY);
  } catch (_) {
    return null;
  }
}

export async function hasVaultBioKey() {
  try {
    const key = await vaultIdbOp('get', VAULT_BIO_KEY);
    return Boolean(key);
  } catch (_) {
    return false;
  }
}

async function importNonExtractableDek(rawDek) {
  return crypto.subtle.importKey('raw', rawDek, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function wrapRawDekWithPin(rawDek, pin) {
  const pinSalt = crypto.getRandomValues(new Uint8Array(16));
  const pinIv = crypto.getRandomValues(new Uint8Array(12));
  const kek = await deriveSyncKey(pin, pinSalt);
  const wrappedDek = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: pinIv }, kek, rawDek));
  return { pinSalt, pinIv, wrappedDek };
}

async function unwrapRawDekWithPin(meta, pin) {
  if (!meta || !meta.pinSalt || !meta.pinIv || !meta.wrappedDek) {
    throw new Error('Metadados do cofre local ausentes ou corrompidos.');
  }
  const kek = await deriveSyncKey(pin, new Uint8Array(meta.pinSalt));
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(meta.pinIv) },
      kek,
      new Uint8Array(meta.wrappedDek)
    );
    return new Uint8Array(plain);
  } catch (_) {
    const err = new Error('PIN incorreto para descriptografar o cofre local.');
    err.wrongPassword = true;
    throw err;
  }
}

export async function enableLocalVaultWithPin(pin, { bioEnabled = false, bioCredId = '' } = {}) {
  const rawDek = crypto.getRandomValues(new Uint8Array(32));
  const vaultSalt = crypto.getRandomValues(new Uint8Array(16));
  const { pinSalt, pinIv, wrappedDek } = await wrapRawDekWithPin(rawDek, pin);
  const dekKey = await importNonExtractableDek(rawDek);
  rawDek.fill(0);

  const canBio = Boolean(bioEnabled && bioCredId);
  const meta = {
    version: 1,
    vaultSalt,
    pinSalt,
    pinIv,
    wrappedDek,
    bioEnabled: canBio,
    bioCredId: canBio ? String(bioCredId) : '',
    updatedAt: new Date().toISOString()
  };

  await vaultIdbOp('put', VAULT_META_KEY, meta);
  if (canBio) {
    await vaultIdbOp('put', VAULT_BIO_KEY, dekKey);
  } else {
    await vaultIdbOp('del', VAULT_BIO_KEY).catch(() => {});
  }

  activeVaultKey = dekKey;
  activeVaultSalt = vaultSalt;
  return meta;
}

export async function unlockVaultWithPin(pin) {
  const meta = await loadVaultMeta();
  const rawDek = await unwrapRawDekWithPin(meta, pin);
  const dekKey = await importNonExtractableDek(rawDek);
  rawDek.fill(0);

  activeVaultKey = dekKey;
  activeVaultSalt = new Uint8Array(meta.vaultSalt || meta.pinSalt);
  return { key: activeVaultKey, salt: activeVaultSalt };
}

export async function unlockVaultWithBioKey() {
  const meta = await loadVaultMeta();
  if (!meta || !meta.bioEnabled) return null;
  const bioKey = await vaultIdbOp('get', VAULT_BIO_KEY);
  if (!bioKey) return null;

  activeVaultKey = bioKey;
  activeVaultSalt = new Uint8Array(meta.vaultSalt || meta.pinSalt);
  return { key: activeVaultKey, salt: activeVaultSalt };
}

export async function rewrapVaultForNewPin(currentPin, newPin) {
  const meta = await loadVaultMeta();
  if (!meta) return false;
  const rawDek = await unwrapRawDekWithPin(meta, currentPin);
  const { pinSalt, pinIv, wrappedDek } = await wrapRawDekWithPin(rawDek, newPin);
  rawDek.fill(0);

  const updated = {
    ...meta,
    pinSalt,
    pinIv,
    wrappedDek,
    updatedAt: new Date().toISOString()
  };
  await vaultIdbOp('put', VAULT_META_KEY, updated);
  return true;
}

export async function syncVaultBiometrics({ bioEnabled = false, bioCredId = '' } = {}) {
  const meta = await loadVaultMeta();
  if (!meta) return false;
  const canBio = Boolean(bioEnabled && bioCredId && activeVaultKey);
  const updated = {
    ...meta,
    bioEnabled: canBio,
    bioCredId: canBio ? String(bioCredId) : '',
    updatedAt: new Date().toISOString()
  };
  await vaultIdbOp('put', VAULT_META_KEY, updated);
  if (canBio) {
    await vaultIdbOp('put', VAULT_BIO_KEY, activeVaultKey);
  } else {
    await vaultIdbOp('del', VAULT_BIO_KEY).catch(() => {});
  }
  return true;
}

// Retira a chave do cofre apenas da RAM (sem apagar metadados no IndexedDB),
// permitindo regravar os bancos em claro com rollback seguro em caso de falha.
export function suspendLocalVault() {
  if (!activeVaultKey || !activeVaultSalt) return null;
  const snapshot = { key: activeVaultKey, salt: activeVaultSalt };
  activeVaultKey = null;
  activeVaultSalt = null;
  return snapshot;
}

export function restoreLocalVault(snapshot) {
  if (!snapshot || !snapshot.key || !snapshot.salt) return false;
  activeVaultKey = snapshot.key;
  activeVaultSalt = snapshot.salt;
  return true;
}

export async function clearLocalVault() {
  activeVaultKey = null;
  activeVaultSalt = null;
  await vaultIdbOp('del', VAULT_META_KEY).catch(() => {});
  await vaultIdbOp('del', VAULT_BIO_KEY).catch(() => {});
}

export async function sealLocalBytes(bytes, ctx = null) {
  const key = ctx ? ctx.key : activeVaultKey;
  const salt = ctx ? ctx.salt : activeVaultSalt;
  if (!key || !salt) return bytes;
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return sealDb(u8, key, salt);
}

export async function openLocalBytes(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!isSealedBytes(u8)) return u8;
  if (!activeVaultKey) throw new Error('Cofre local bloqueado. Desbloqueie o aplicativo primeiro.');
  return openDb(u8, activeVaultKey);
}
