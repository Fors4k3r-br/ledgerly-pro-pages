// Inicialização principal da aplicação (DOMContentLoaded) e controle do botão Voltar (popstate).

import { isNativeApp, nativeAddBackButtonListener, nativeSetSystemBarStyle } from '../native/native-bridge.js';
import { db, isAppExited } from './state.js';
import { refreshAllViews } from './events.js';
import { getSetting, initSQLiteDatabase } from './database.js';
import { setTodayDateOnManualForm } from '../notes/notes-manager.js';
import { loadBrapiSettingsToUI, syncAllQuotesFromBrapi } from '../portfolio/brapi.js';
import { captureDailyPortfolioSnapshot } from '../portfolio/positions.js';
import { maybeShowWhatsNew } from '../pwa/updates-and-sw.js';
import { checkLockScreenOnStartup, initAutoLockWatchers, requestExitApp, unlockLocalVaultOnStartup } from '../security/lock-screen.js';
import { syncOnStart } from '../sync/google-drive.js';
import { closeTopmostModalOnly, consumeStaleHistoryRewind, handleAppBackNavigation, initNavigationHistory, setHandlingPopstate, syncBrowserHistoryDepth } from '../ui/navigation.js';

function handleHardwareBackAction() {
  if (isAppExited) return;

  setHandlingPopstate(true);
  try {
    // Nunca navega entre abas por trás da tela de bloqueio.
    const lockScreen = document.getElementById('lockScreen');
    if (lockScreen && !lockScreen.classList.contains('hidden')) {
      if (closeTopmostModalOnly()) return;
      requestExitApp();
      return;
    }

    const outcome = handleAppBackNavigation();
    if (outcome === 'handled') return;

    // Último clique no botão Voltar (já na tela inicial fixa) abre exatamente o mesmo
    // fluxo de confirmação e encerramento seguro do botão "Sair" do menu.
    requestExitApp();
  } finally {
    setHandlingPopstate(false);
  }
}

// Intercepta o botão/gesto "Voltar" imediatamente (fora do DOMContentLoaded),
// sem depender da conclusão de sync, desbloqueio ou cotações.
const nativeBackAttached = isNativeApp() && Boolean(nativeAddBackButtonListener(() => handleHardwareBackAction()));
if (!nativeBackAttached) {
  window.addEventListener('popstate', (event) => {
    syncBrowserHistoryDepth(event.state);
    if (consumeStaleHistoryRewind()) return;
    handleHardwareBackAction();
  });
}

// Inicialização ao carregar a página
window.addEventListener('DOMContentLoaded', async () => {
  lucide.createIcons();
  setTodayDateOnManualForm();

  if (isNativeApp()) {
    nativeSetSystemBarStyle(document.documentElement.getAttribute('data-theme') || 'default');
    // O seletor de pasta (webkitdirectory) não é suportado pelo Android WebView; mantém seleção múltipla de PDFs.
    const dirBtn = document.getElementById('btnImportPdfDir');
    if (dirBtn) dirBtn.classList.add('hidden');
  }

  // Inicializa o array controlado de histórico e a guarda do botão Voltar
  initNavigationHistory();

  const initResult = await initSQLiteDatabase();
  if (isAppExited) return;
  if (initResult && initResult.needsUnlock) {
    await unlockLocalVaultOnStartup(initResult);
  }
  if (isAppExited || !db) return;
  loadBrapiSettingsToUI();
  checkLockScreenOnStartup();
  initAutoLockWatchers();
  refreshAllViews();
  // Primeiro reconcilia os bancos locais com o Google Drive. Nenhuma rotina
  // automática deve alterar o SQLite antes de decidir qual versão prevalece.
  const startupSyncOk = await syncOnStart();
  if (isAppExited || !db) return;
  maybeShowWhatsNew();

  // Se a sincronização estiver conectada mas não puder ser concluída (offline,
  // login expirado ou conflito pendente), não modifica o banco antes do próximo
  // ciclo. Isso impede que uma captura/cotação transforme dados antigos em upload.
  if (startupSyncOk) {
    await captureDailyPortfolioSnapshot();
    if (isAppExited || !db) return;

    // Só atualiza cotações depois da sincronização inicial.
    if (getSetting('brapi_auto_sync') === '1' && getSetting('brapi_token')) {
      await syncAllQuotesFromBrapi(true);
    }
  } else {
    console.warn('Inicialização: captura diária e atualização automática de cotações adiadas porque a sincronização inicial não foi concluída.');
  }
});
