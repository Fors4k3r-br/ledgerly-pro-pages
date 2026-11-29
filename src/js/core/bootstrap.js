// Inicialização principal da aplicação (DOMContentLoaded) e controle do botão Voltar (popstate).

import { isAppExited } from './state.js';
import { refreshAllViews } from './events.js';
import { getSetting, initSQLiteDatabase } from './database.js';
import { setTodayDateOnManualForm } from '../notes/notes-manager.js';
import { loadBrapiSettingsToUI, syncAllQuotesFromBrapi } from '../portfolio/brapi.js';
import { captureDailyPortfolioSnapshot } from '../portfolio/positions.js';
import { maybeShowWhatsNew } from '../pwa/updates-and-sw.js';
import { checkLockScreenOnStartup, initAutoLockWatchers, unlockLocalVaultOnStartup } from '../security/lock-screen.js';
import { syncOnStart } from '../sync/google-drive.js';
import { closeTopmostModalOnly, ensureBackGuard, handleAppBackNavigation, initNavigationHistory, showToast } from '../ui/navigation.js';

let lastBackPressTime = 0;

function handleDoubleBackToExit() {
  const now = Date.now();
  if (now - lastBackPressTime < 2500) {
    history.back();
    return;
  }
  lastBackPressTime = now;
  showToast('Pressione mais uma vez para sair do aplicativo.', 'info');
  ensureBackGuard();
}

// Intercepta o botão "Voltar" do celular imediatamente (fora do DOMContentLoaded),
// sem depender da conclusão de sync, desbloqueio ou cotações.
window.addEventListener('popstate', () => {
  if (isAppExited) return;

  // Nunca navega entre abas por trás da tela de bloqueio.
  const lockScreen = document.getElementById('lockScreen');
  if (lockScreen && !lockScreen.classList.contains('hidden')) {
    if (closeTopmostModalOnly()) {
      ensureBackGuard();
      return;
    }
    handleDoubleBackToExit();
    return;
  }

  const outcome = handleAppBackNavigation();
  if (outcome === 'handled') {
    lastBackPressTime = 0;
    return;
  }
  handleDoubleBackToExit();
});

// Inicialização ao carregar a página
window.addEventListener('DOMContentLoaded', async () => {
  lucide.createIcons();
  setTodayDateOnManualForm();

  // Inicializa o array controlado de histórico e a guarda do botão Voltar
  initNavigationHistory();

  const initResult = await initSQLiteDatabase();
  if (initResult && initResult.needsUnlock) {
    await unlockLocalVaultOnStartup(initResult);
  }
  loadBrapiSettingsToUI();
  checkLockScreenOnStartup();
  initAutoLockWatchers();
  refreshAllViews();
  // Primeiro reconcilia os bancos locais com o Google Drive. Nenhuma rotina
  // automática deve alterar o SQLite antes de decidir qual versão prevalece.
  const startupSyncOk = await syncOnStart();
  maybeShowWhatsNew();

  // Se a sincronização estiver conectada mas não puder ser concluída (offline,
  // login expirado ou conflito pendente), não modifica o banco antes do próximo
  // ciclo. Isso impede que uma captura/cotação transforme dados antigos em upload.
  if (startupSyncOk) {
    await captureDailyPortfolioSnapshot();

    // Só atualiza cotações depois da sincronização inicial.
    if (getSetting('brapi_auto_sync') === '1' && getSetting('brapi_token')) {
      await syncAllQuotesFromBrapi(true);
    }
  } else {
    console.warn('Inicialização: captura diária e atualização automática de cotações adiadas porque a sincronização inicial não foi concluída.');
  }
});
