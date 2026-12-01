// Fluxos de backup local (.lgp e .db individuais), restauração local/nuvem e limpeza da carteira.

import { downloadOrShareFile } from '../native/native-bridge.js';
import { deriveSyncKey, openDb, sealDb } from '../security/encryption.js';
import { clearLocalVault, isLocalVaultActive, restoreLocalVault, suspendLocalVault, syncVaultBiometrics } from '../security/local-vault.js';
import { SQL, db, setDb, dailyDb, setDailyDb, isAppExited, setStagedNotesQueue } from './state.js';
import { refreshAllViews } from './events.js';
import { LEDGERLY_MIN_CENTRAL_SCHEMA_VERSION, LEDGERLY_SCHEMA_VERSION, createCentralSchema, createDailySchema, getSetting, persistSQLiteToIndexedDB, setSetting, updateDatabaseStats, waitForPendingPersist } from './database.js';
import { renderStagingScreen } from '../notes/notes-manager.js';
import { renderOnboarding } from '../portfolio/positions.js';
import { updateSecurityUIState } from '../security/lock-screen.js';
import { applyRemoteDb, clearConflictBackups, deleteCloudDb, disconnectSyncLocal, driveDeleteExtras, driveDownload, driveFind, ensureKey, exportSyncPackage, getToken, hashCurrentPair, packSyncPackage, prefetched, setPrefetched, renderSyncCard, sanitizedExport, saveSyncState, setSyncStatusFlags, syncAfterPersist, syncState, unpackSyncPackage, updateConnectionBadge, validateDatabasePair, wipeAllData } from '../sync/google-drive.js';
import { ledgerlyModal, openConfirmDialog, showToast, switchTab } from '../ui/navigation.js';

async function generateSQLiteBackupFileObject(password = '') {
  const pair = await unpackSyncPackage(await exportSyncPackage());
  const safeCentral = sanitizedExport(pair.central);
  const binaryArray = await packSyncPackage(safeCentral, pair.daily);
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}`;

  if (password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveSyncKey(password, salt);
    const sealed = await sealDb(binaryArray, key, salt);
    const fileName = `ledgerly_conjunto_${stamp}_protegido.lgp`;
    return { blob: new Blob([sealed], { type: 'application/octet-stream' }), fileName, encrypted: true };
  }

  const fileName = `ledgerly_conjunto_${stamp}.lgp`;
  return { blob: new Blob([binaryArray], { type: 'application/octet-stream' }), fileName, encrypted: false };
}

export async function downloadLocalSQLiteBackup(options = {}) {
  let mode = options && options.mode ? options.mode : null;
  if (!mode) {
    const choice = await ledgerlyModal({
      title: 'Baixar backup completo (.lgp)',
      message: 'Escolha se deseja proteger o arquivo de backup com senha (criptografia AES-256-GCM) ou exportar sem senha.',
      buttons: [
        { label: 'Proteger com senha (Recomendado)', value: 'encrypted', primary: true },
        { label: 'Exportar sem senha', value: 'plain' },
        { label: 'Cancelar', value: 'cancel' }
      ]
    });
    if (choice.value === 'cancel') return;
    mode = choice.value;
  }

  let password = '';
  if (mode === 'encrypted') {
    const pwRes = await ledgerlyModal({
      title: 'Definir senha do backup (.lgp)',
      message: 'Crie uma senha com pelo menos 8 caracteres para criptografar este arquivo. Sem ela não será possível restaurar o backup.',
      password: 2,
      passwordPlaceholder: 'Senha do backup',
      minLength: 8,
      buttons: [
        { label: 'Gerar backup protegido', value: 'ok', primary: true, needsPw: true },
        { label: 'Cancelar', value: 'cancel' }
      ]
    });
    if (pwRes.value !== 'ok') return;
    password = pwRes.pw;
  }

  try {
    const { blob, fileName, encrypted } = await generateSQLiteBackupFileObject(password);
    const nowFormatted = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    await setSetting('ultimo_backup', nowFormatted);
    updateDatabaseStats();
    updateSecurityUIState();
    const dl = await triggerBlobDownload(blob, fileName, { dialogTitle: 'Salvar backup do Ledgerly Pro' });
    if (!dl || !dl.cancelled) {
      showToast(
        dl && dl.savedPath
          ? `Backup salvo em ${dl.savedPath}`
          : (encrypted ? `Backup protegido por senha (${fileName}) exportado!` : `Backup do banco de dados (${fileName}) exportado!`),
        'success'
      );
    }
  } catch (err) {
    console.error('Falha ao gerar backup local:', err);
    showToast('Não foi possível gerar o arquivo de backup.', 'error');
  }
}

// Exporta um banco SQLite convencional para consulta externa.
// A cópia é sanitizada: remove configurações locais/sensíveis, sem alterar o banco ativo.
export async function downloadIndividualSQLiteDatabase(which) {
  const database = which === 'daily' ? dailyDb : db;
  if (!database) { showToast('Banco de dados ainda não está disponível.', 'error'); return; }
  let copy = null;
  try {
    copy = new SQL.Database(database.export());
    if (which === 'central') {
      copy.run('DELETE FROM configuracoes_seguranca');
      copy.run('VACUUM');
    }
    const bytes = copy.export();
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const fileName = `ledgerly_${which}_${stamp}.db`;
    const dl = await triggerBlobDownload(new Blob([bytes], { type: 'application/vnd.sqlite3' }), fileName, { dialogTitle: 'Salvar banco SQLite' });
    if (!dl || !dl.cancelled) {
      showToast(dl && dl.savedPath ? `Salvo em ${dl.savedPath}` : `${fileName} exportado para consulta.`, 'success');
    }
  } catch (error) {
    console.error('Falha ao exportar banco SQLite individual:', error);
    showToast('Não foi possível exportar o banco SQLite.', 'error');
  } finally { try { copy?.close(); } catch (_) {} }
}

async function triggerBlobDownload(blob, fileName, options = {}) {
  return await downloadOrShareFile(blob, fileName, blob.type || 'application/octet-stream', options);
}

export async function requestRestoreDatabase() {
  const choice = await ledgerlyModal({ title: 'Restaurar banco de dados', message: 'Escolha de onde deseja recuperar o conjunto central.db + daily.db.',
    buttons: [{ label: 'Arquivo deste aparelho (.lgp)', value: 'local', primary: true }, { label: 'Google Drive (nuvem)', value: 'cloud' }, { label: 'Cancelar', value: 'cancel' }] });
  if (choice.value === 'local') { document.getElementById('restoreDbInput')?.click(); return; }
  if (choice.value === 'cloud') await restoreDatabaseFromDrive();
}

async function restoreDatabaseFromDrive() {
  if (isAppExited || !db || !dailyDb) return;
  try {
    if (!navigator.onLine) throw new Error('Conecte-se à internet para restaurar o backup do Google Drive.');
    setPrefetched(null);
    const token = await getToken('interactive');
    if (isAppExited || !db || !dailyDb) return;
    const remote = await driveFind(token);
    if (isAppExited || !db || !dailyDb) return;
    if (!remote) throw new Error('Nenhum backup Ledgerly foi encontrado no Google Drive.');
    const keyResult = await ensureKey(remote, token);
    if (isAppExited || !db || !dailyDb) return;
    if (keyResult.remoteDeleted) throw new Error('O backup da nuvem foi removido durante a redefinição da senha. Nenhum dado foi restaurado.');
    const bytes = (prefetched && prefetched.rev === (remote.appProperties || {}).rev)
      ? prefetched.bytes : await openDb(await driveDownload(remote.id, token), keyResult.kd.key);
    if (isAppExited || !db || !dailyDb) return;
    openConfirmDialog({ title: 'Confirmar restauração da nuvem',
      message: 'O backup criptografado foi descriptografado. A carteira e o histórico atuais deste aparelho serão substituídos pelos dados do Google Drive.',
      requirePin: Boolean(getSetting('security_pin_hash')),
      onConfirm: async () => {
        if (isAppExited || !db || !dailyDb) return;
        try {
          const applied = await applyRemoteDb(bytes);
          if (!applied || isAppExited || !db || !dailyDb) return;
          const rev = (remote.appProperties || {}).rev || null;
          const localHash = await hashCurrentPair();
          if (isAppExited) return;
          saveSyncState({ connected: true, needsLogin: false, fileId: remote.id, baseRev: rev, syncedHash: localHash,
            localChangedAt: (remote.appProperties || {}).ts || remote.modifiedTime || new Date().toISOString(), lastSync: new Date().toISOString(),
            hasLocalUserChanges: false, recoveredFromEmptyIdb: false });
          setSyncStatusFlags({ syncPending: false, syncCloudMissing: false, syncConflict: false });
          updateConnectionBadge(); renderSyncCard(); refreshAllViews(); renderOnboarding(); switchTab('carteira');
          showToast('Conjunto central.db + daily.db restaurado do Google Drive.', 'success');
          try { await driveDeleteExtras(token, remote.id); } catch (cleanupError) { console.warn('Não foi possível remover backups duplicados do Drive:', cleanupError); showToast('Restauração concluída, mas não foi possível remover todas as cópias duplicadas da nuvem.', 'info'); }
        } catch (restoreError) {
          if (!isAppExited) {
            console.error('Falha ao aplicar backup do Google Drive:', restoreError);
            showToast('Falha ao restaurar da nuvem: ' + ((restoreError && restoreError.message) || restoreError), 'error');
          }
        }
      }
    });
  } catch (error) {
    if (!isAppExited && !(error && error.cancelled)) { console.error('Restauração do Google Drive:', error); showToast('Falha ao restaurar da nuvem: ' + ((error && error.message) || error), 'error'); }
  } finally { setPrefetched(null); }
}

export async function handleRestoreSQLiteFile(event) {
  const file = event.target.files?.[0]; event.target.value = ''; if (!file) return;
  const rawBuffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(rawBuffer);
  const fileHeader = new TextDecoder().decode(rawBytes.slice(0, 4));
  if (fileHeader === 'SQLi') { showToast('Este arquivo contém apenas um banco SQLite individual. Para restaurar a carteira, selecione o backup completo Ledgerly (.lgp).', 'info'); return; }

  let packageBytes = rawBytes;
  if (fileHeader === 'LGY1' || fileHeader === 'LGY0') {
    if (rawBytes.byteLength < 36) {
      showToast('Arquivo de backup criptografado inválido ou incompleto.', 'error');
      return;
    }
    const salt = rawBytes.slice(4, 20);
    let decrypted = null;
    while (!decrypted) {
      const pwRes = await ledgerlyModal({
        title: 'Backup protegido por senha',
        message: `O arquivo "${file.name}" está criptografado com AES-256-GCM. Digite a senha definida ao exportar este backup:`,
        password: 1,
        passwordPlaceholder: 'Senha do backup',
        minLength: 1,
        buttons: [
          { label: 'Descriptografar e continuar', value: 'ok', primary: true, needsPw: true },
          { label: 'Cancelar', value: 'cancel' }
        ]
      });
      if (pwRes.value !== 'ok') return;
      try {
        const key = await deriveSyncKey(pwRes.pw, salt);
        decrypted = await openDb(rawBytes, key);
      } catch (err) {
        if (err && err.wrongPassword) {
          showToast('Senha do backup incorreta. Tente novamente.', 'error');
          continue;
        }
        showToast((err && err.message) || 'Não foi possível descriptografar o backup.', 'error');
        return;
      }
    }
    packageBytes = decrypted;
  }

  const confirmAction = async () => {
    if (isAppExited || !db || !dailyDb) return;
    await waitForPendingPersist();
    if (isAppExited || !db || !dailyDb) return;
    let nextCentral=null, nextDaily=null;
    const previousCentral=db, previousDaily=dailyDb;
    const prevPinHash=getSetting('security_pin_hash')||'';
    let restored=false;
    let vaultSnap=null;
    let shouldClearVault=false;
    let shouldSyncVaultBio=false;
    try {
      const pair=await unpackSyncPackage(packageBytes);
      if (isAppExited || !db || !dailyDb) return;
      if (pair.manifest.central.schemaVersion < LEDGERLY_MIN_CENTRAL_SCHEMA_VERSION || pair.manifest.central.schemaVersion > LEDGERLY_SCHEMA_VERSION || pair.manifest.daily.schemaVersion !== 1) throw new Error('O backup usa versões de schema incompatíveis.');
      nextCentral=new SQL.Database(pair.central); nextDaily=new SQL.Database(pair.daily);
      validateDatabasePair(nextCentral,nextDaily);
      const localBiometricId=getSetting('biometrics_cred_id');
      window.__ledgerlyApplying=true; setDb(nextCentral); setDailyDb(nextDaily);
      createCentralSchema(db); createDailySchema(dailyDb);
      if (localBiometricId && !getSetting('biometrics_cred_id')) db.run("INSERT OR REPLACE INTO configuracoes_seguranca(chave,valor) VALUES('biometrics_cred_id',?)",[localBiometricId]);
      if (!getSetting('biometrics_cred_id')) db.run("INSERT OR REPLACE INTO configuracoes_seguranca(chave,valor) VALUES('biometrics_enabled','0')");
      if (isLocalVaultActive()) {
        const nextPinHash = getSetting('security_pin_hash') || '';
        const nextEnabled = getSetting('security_enabled') === '1' && Boolean(nextPinHash);
        if (!nextEnabled || (prevPinHash && nextPinHash !== prevPinHash)) {
          shouldClearVault = true;
          vaultSnap = suspendLocalVault();
        } else {
          shouldSyncVaultBio = true;
        }
      }
      await persistSQLiteToIndexedDB({suppressSync:true});
      restored=true;
      if (!isAppExited) {
        try {
          if (shouldClearVault) {
            await clearLocalVault();
          } else if (shouldSyncVaultBio) {
            await syncVaultBiometrics({
              bioEnabled: getSetting('biometrics_enabled') === '1',
              bioCredId: getSetting('biometrics_cred_id') || ''
            });
          }
        } catch (vaultError) {
          console.warn('Backup restaurado, mas não foi possível atualizar metadados do cofre local:', vaultError);
        }
      }
    } catch(err) {
      restoreLocalVault(vaultSnap);
      console.error('Erro ao restaurar conjunto SQLite:',err);
      try { if (!isAppExited) { if (db===nextCentral) setDb(previousCentral); if (dailyDb===nextDaily) setDailyDb(previousDaily); } nextCentral?.close(); nextDaily?.close(); } catch(_) {}
      if (!isAppExited) showToast((err && err.message) || 'O arquivo selecionado não é um conjunto Ledgerly válido.', 'error');
    } finally { window.__ledgerlyApplying=false; }
    if (restored) {
      try { previousCentral?.close(); previousDaily?.close(); } catch(_) {}
      if (isAppExited) return;
      try { refreshAllViews(); switchTab('carteira'); } catch(uiErr) { console.error('Erro ao atualizar telas após restauração:', uiErr); }
      showToast('Conjunto central.db + daily.db restaurado com sucesso!', 'success');
    }
    if (restored && !isAppExited && syncState().connected) await syncAfterPersist().catch(e=>console.warn('Não foi possível agendar a sincronização após a restauração:',e));
  };
  openConfirmDialog({ title:'Restaurar conjunto de bancos', message:`Deseja substituir central.db e daily.db pelo conjunto de backup "${file.name}"?`, requirePin:Boolean(getSetting('security_pin_hash')), onConfirm:confirmAction });
}

export async function requestWipeDatabase() {
  const choice = await ledgerlyModal({ title: 'Limpar todos os dados',
    message: 'Escolha o alcance da limpeza. O PIN, as configurações e o token da brapi serão mantidos.',
    buttons: [{ label: 'Somente neste aparelho', value: 'local', primary: true }, { label: 'Aparelho + Google Drive', value: 'all' }, { label: 'Cancelar', value: 'cancel' }] });
  if (choice.value === 'cancel') return;
  const cloud = choice.value === 'all';
  openConfirmDialog({ title: cloud ? 'Apagar carteira e backup da nuvem?' : 'Limpar dados deste aparelho?',
    message: cloud
      ? 'Serão apagados os dados de investimentos deste aparelho e TODOS os backups Ledgerly encontrados no Google Drive. A cópia criptografada da nuvem também será excluída. A sincronização será desconectada para impedir que o backup seja recriado. Esta ação não pode ser desfeita.'
      : 'Serão apagados os dados de investimentos deste aparelho. O backup do Google Drive será mantido, mas a sincronização será desconectada para impedir que a carteira vazia sobrescreva a cópia da nuvem. Uma cópia local de segurança ficará disponível para restauração.',
    requirePin: Boolean(getSetting('security_pin_hash')),
    onConfirm: async () => {
      try {
        if (cloud) await deleteCloudDb();
        await wipeAllData({ keepLocalRecovery: !cloud, suppressSync: true });
        await disconnectSyncLocal();
        if (cloud) { await clearConflictBackups(); }
        setStagedNotesQueue([]); renderStagingScreen(); refreshAllViews(); updateConnectionBadge(); renderSyncCard();
        showToast(cloud ? 'Dados locais e backup do Google Drive excluídos.' : 'Dados locais limpos. O backup da nuvem foi preservado e a sincronização desconectada.', 'success');
      } catch (error) {
        showToast('Falha ao limpar os dados: ' + ((error && error.message) || error), 'error');
      }
    }
  });
}
