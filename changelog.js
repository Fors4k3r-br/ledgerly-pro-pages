// Única fonte da versão do app. A cada entrega, edite APENAS este arquivo:
//   - suba "version" e "build" (o build define o nome do cache do service worker);
//   - acrescente uma entrada nova no INÍCIO de "entries" com as mudanças, em linguagem simples.
globalThis.LEDGERLY_CHANGELOG = {
  version: '1.4.92',
  build: 116,
  entries: [
    {
      version: '1.4.92',
      date: '2026-12-06',
      notes: [
        'Menu (Instalar aplicativo): agora fica oculto no APK e no PWA já instalado, aparece no navegador apenas quando o navegador disponibiliza o prompt de instalação e some automaticamente após instalar.'
      ]
    },
    {
      version: '1.4.91',
      date: '2026-12-06',
      notes: [
        'Menu: a opção Instalar aplicativo aparecia sempre, no APK e no PWA, porque o CSS do item do menu vencia a regra de ocultar. Agora ela some no APK e no PWA já instalado, e aparece no PWA só quando o navegador permite instalar.'
      ]
    },
    {
      version: '1.4.90',
      date: '2026-12-06',
      notes: [
        'Tela de PIN: agora mostra quantas vezes o PIN foi digitado errado (por exemplo, 3 de 5) e, após 5 erros, o bloqueio com contagem regressiva ao vivo (mm:ss). Campo e botão ficam desabilitados até o fim da espera, e o aviso informa quanto tempo a próxima tentativa errada bloqueia. O bloqueio continua valendo ao fechar e abrir o app.',
        'Configurações > Versão (APK e PWA): ao verificar atualização o texto mostra Verificando nova versão do aplicativo… e, terminada a verificação, volta ao texto original (Toque em Verificar atualização para procurar novidades.); o resultado aparece só no toast.'
      ]
    },
    {
      version: '1.4.89',
      date: '2026-12-05',
      notes: [
        'Sincronização com Google Drive: o token de acesso (refresh token) agora é salvo criptografado (AES-256-GCM) com uma chave não exportável no IndexedDB. Tokens antigos são migrados automaticamente na primeira leitura (preservando o dado original em caso de falha) e tanto o token quanto a chave são apagados ao desconectar a sincronização.'
      ]
    },
    {
      version: '1.4.88',
      date: '2026-12-03',
      notes: [
        'APK: o aviso de nova versão agora tem o botão Atualizar agora. O app baixa o APK da Release publicada no GitHub, confere a integridade (SHA-256) e abre o instalador do Android; seus dados são mantidos. Na primeira vez o Android pede permissão para o Ledgerly Pro instalar aplicativos. A mensagem não traz mais o passo a passo.',
        'Gerar APK: o arquivo se chama Ledgerly Pro_v<versão>.apk (zip Ledgerly Pro_v<versão>.zip, ou APK direto sem zip) e o workflow pode publicar o APK assinado em Releases (por padrão como rascunho; a atualização pelo app só enxerga Releases publicadas).',
        'Publicar GitHub Pages: nova trava confere se todos os arquivos do precache do service worker existem no site antes do deploy.'
      ]
    },
    {
      version: '1.4.87',
      date: '2026-12-03',
      notes: [
        'APK: nova opção em Segurança, Permitir capturas de tela. Com ela marcada, prints e gravação de tela funcionam e o app continua oculto no seletor de apps (Android 13 ou superior; antes disso a miniatura pode aparecer). Desmarcada (padrão), as capturas continuam bloqueadas.',
        'APK: removida a linha de diagnóstico de layout de Configurações > Sobre.'
      ]
    },
    {
      version: '1.4.86',
      date: '2026-12-02',
      notes: [
        'PWA: abrir direto um arquivo do site (dividendos.json, changelog.js, manifest.json) mostra o arquivo, e endereços inexistentes dão 404, em vez de abrir o app. O app e o APK continuam lendo os arquivos normalmente.',
        'Gerar APK: sem os Secrets do keystore o workflow agora publica o APK de debug em vez de falhar; removidos do log o SHA-256 do Secret e o build.gradle. Plugins do Capacitor com versões fixas no package.json.'
      ]
    },
    {
      version: '1.4.85',
      date: '2026-12-02',
      notes: [
        'Proventos: excluir um lançamento não pede mais o PIN; continua a janela de confirmação (Cancelar / Confirmar).'
      ]
    },
    {
      version: '1.4.84',
      date: '2026-12-02',
      notes: [
        'APK: eliminada a margem/faixa extra da barra inferior e do topo ao marcar o ambiente nativo (html.native-app) e zerar --sat/--sab na WebView, evitando somar duas vezes os insets já aplicados pelo MainActivity.java, além de travar a largura em 100% sem transbordo horizontal. No PWA nada muda.'
      ]
    },
    {
      version: '1.4.83',
      date: '2026-12-02',
      notes: [
        'PWA e APK: a barra inferior de navegação agora permanece sempre fixa na base e fica oculta por baixo do teclado virtual ao abrir um campo de texto, sem subir nem cobrir a tela, mantendo a rolagem automática para deixar o campo ativo visível.',
        'APK: corrigida a largura extra da barra inferior (ajuste de box-sizing e contenção à largura da janela).'
      ]
    },
    {
      version: '1.4.82',
      date: '2026-12-01',
      notes: [
        'APK: o login do Google não entra mais em loop. O retorno é aceito mesmo se o Android reabrir o app do zero (o estado do login fica salvo) e retornos de tentativas antigas são ignorados em vez de gerar Falha de validação de estado. Se o app tiver sido reaberto, aparece o aviso Google Drive conectado e basta tocar de novo na opção desejada.',
        'APK: o teclado não esmaga mais a tela nem empurra a barra inferior para o topo (o Capacitor reduzia a área duas vezes). A barra inferior fica por baixo do teclado, como no PWA. O PWA não muda.'
      ]
    },
    {
      version: '1.4.81',
      date: '2026-12-01',
      notes: [
        'APK: o login do Google voltava para o PWA no navegador e o app ficava travado. O service worker agora nunca intercepta a página de retorno (oauth-callback.html) e o app repassa o código ao APK por deep link mesmo se um service worker antigo entregar o PWA.',
        'APK: barra inferior mais baixa. A área segura do Android passou a ser contada uma única vez (antes somava o espaço duas vezes). Em Configurações > Sobre aparece uma linha de diagnóstico da tela, só no APK. O PWA não muda.'
      ]
    },
    {
      version: '1.4.80',
      date: '2026-12-01',
      notes: [
        'Correção do PWA que não enxergava versões novas: o workflow do GitHub Pages não publicava o service-worker.js (agora publica, com trava que falha o deploy se faltar) e o registro ignora o cache HTTP. O app também passa a conferir o servidor ao abrir, ao voltar do segundo plano e ao recuperar a internet; se o service worker não trouxer a versão nova, aparece o aviso Atualizar, que limpa o cache do app e recarrega (seus dados são mantidos).'
      ]
    },
    {
      version: '1.4.79',
      date: '2026-12-01',
      notes: [
        'Alinhamento do redirect_uri de retorno OAuth no APK para o caminho real do GitHub Pages (https://fors4k3r-br.github.io/ledgerly-pro-pages/oauth-callback.html) no google-drive.js e no worker/workers.js.'
      ]
    },
    {
      version: '1.4.78',
      date: '2026-12-01',
      notes: [
        'Publicação automática no GitHub Pages (.github/workflows/pages.yml) incluindo oauth-callback.html em /ledgerly-pro/oauth-callback.html, retorno via intent:// no Android e posicionamento do intent-filter OAuth dentro da <activity> principal no AndroidManifest.xml.'
      ]
    },
    {
      version: '1.4.77',
      date: '2026-12-01',
      notes: [
        'Ajuste de teclado virtual (IME) no APK Android: inclusão de WindowInsetsCompat.Type.ime() no MainActivity.java e android:windowSoftInputMode="adjustResize" no AndroidManifest.xml para que modais de PIN, senha, formulários e o diálogo de renomear arquivos exportados fiquem sempre visíveis acima do teclado.'
      ]
    },
    {
      version: '1.4.76',
      date: '2026-12-01',
      notes: [
        'Sincronização com Google Drive no APK via Chrome Custom Tabs e deep link (oauth-callback.html + br.com.ledgerly.pro://oauth2redirect), reutilizando o mesmo projeto/Client ID da PWA e o Cloudflare Worker atualizado com suporte a redirect_uri autorizado.'
      ]
    },
    {
      version: '1.4.75',
      date: '2026-12-01',
      notes: [
        'Truncamento de proventos no padrão B3/escrituradores (calendar.js e proventos.js): adicionado truncB3Cents() para desprezar frações de centavo (a partir da 3ª casa decimal) no cálculo do valor bruto e do IR sobre JCP, alinhando o valor líquido estimado ao valor efetivamente creditado pela B3 (ex.: BBDC4 100 × 0,018975 → Bruto R$ 1,89, IR 17,5% R$ 0,33, Líquido R$ 1,56).'
      ]
    },
    {
      version: '1.4.74',
      date: '2026-12-01',
      notes: [
        'Ajuste da alíquota de IR sobre JCP (calendar.js, proventos.js e index.html): atualizada para 17,5% nos pagamentos a partir de 2026 (mantendo 15% para lançamentos históricos até 2025), tanto na agenda de proventos previstos quanto na sugestão automática do formulário de lançamento.'
      ]
    },
    {
      version: '1.4.73',
      date: '2026-12-01',
      notes: [
        'Salvamento direto em Downloads/LedgerlyPro/ no APK Android (native-bridge.js e .github/workflows/android.yml): adicionado plugin nativo LedgerlyDownloads via MediaStore.Downloads (compatível com Scoped Storage do Android 10+ sem permissões extras) e diálogo rápido para renomear o arquivo antes de salvar (preservando a extensão automaticamente).',
        'Limpeza da tela de importação de notas (index.html, bootstrap.js e notes-manager.js): removido o botão redundante "Importar uma pasta inteira (ignora notas já salvas)" tanto no PWA quanto no APK, mantendo a seleção múltipla de PDFs com aviso discreto de que notas já salvas são ignoradas automaticamente.'
      ]
    },
    {
      version: '1.4.72',
      date: '2026-12-01',
      notes: [
        'Ajuste da barra de status no APK Android (capacitor.config.json e .github/workflows/android.yml): desativado o modo CSS edge-to-edge do SystemBars e aplicado padding nativo por WindowInsets na MainActivity (com fundo #070b14), garantindo que o cabeçalho do app fique sempre abaixo da barra de status do celular como no PWA.',
        'Correção da geração de ícones nativos do APK (.github/workflows/android.yml): geração prévia em 1024x1024 (ícone + foreground + background) e 2732x2732 (splash) via sharp, passando --assetPath resources para o @capacitor/assets com verificação automática de substituição dos arquivos em mipmap-*.'
      ]
    },
    {
      version: '1.4.71',
      date: '2026-12-01',
      notes: [
        'Correções nativas do APK Android (native-bridge.js, backup-restore.js, notes-manager.js e reports-view.js): biometria nativa corrigida para invocar internalAuthenticate sem cancelTitle junto a allowDeviceCredential (resolvendo o erro "Biometria não confirmada"); exportações de PDF, Excel, notas e backups (.lgp/.db) agora salvam diretamente em Documentos/LedgerlyPro/ em vez de abrir o menu de compartilhamento, exibindo o caminho salvo no aviso.',
        'Workflow do APK (.github/workflows/android.yml): substituído setup-android@v3 pela aceitação direta de licenças via sdkmanager pré-instalado e adicionada geração automática dos ícones e splash nativos do Ledgerly Pro via @capacitor/assets.'
      ]
    },
    {
      version: '1.4.70',
      date: '2026-12-01',
      notes: [
        'Nova opção na tela da brapi.dev (index.html, brapi.js e actions.js): adicionada a caixa "Respeitar intervalo mínimo de 30 min" (habilitada por padrão) junto à atualização automática ao abrir o app, ambas alinhadas com a caixa à esquerda, espaçamento uniforme e divisória. Ao desativar, remove apenas o piso de 30 min e mantém a trava pelo intervalo calculado no Controle de Requisições.',
        'Correção do acesso a plugins nativos e botão Voltar no APK Android/Capacitor (native-bridge.js e bootstrap.js): plugin() agora resolve diretamente via window.Capacitor.Plugins antes de recorrer a registerPlugin(), destravando o listener nativo de backButton (além de Filesystem, Share, BiometricAuthNative e PrivacyScreen) e mantendo fallback seguro para popstate.'
      ]
    },
    {
      version: '1.4.69',
      date: '2026-11-30',
      notes: [
        'Aviso de instalação do PWA no navegador móvel (index.html, updates-and-sw.js e actions.js): quando acessado pelo navegador fora do modo instalado, o app agora exibe um banner discreto acima da barra inferior (e um atalho "Instalar aplicativo" no menu lateral) para instalar o Ledgerly Pro com 1 toque no Android (via beforeinstallprompt) ou exibir o passo a passo no Safari do iOS. O aviso fica oculto automaticamente no PWA já instalado, no APK Android e quando fechado pelo usuário.'
      ]
    },
    {
      version: '1.4.68',
      date: '2026-11-30',
      notes: [
        'Tratamento completo dos códigos HTTP da API brapi.dev (brapi.js): token enviado no header Authorization: Bearer (com fallback defensivo apenas em caso de bloqueio de preflight CORS), leitura do campo code retornado pela API, separação dedicada de HTTP 400 (parâmetro/regra inválido), 401 (token ausente/inválido), 403 (recurso não liberado no plano sem derrubar os demais ativos) e 404 (ativo inexistente).',
        'Resiliência para 429, 500 e 503 (brapi.js): HTTP 429 respeita o header Retry-After (segundos ou data HTTP, com teto seguro de 15 s) antes de repetir ou avisar o usuário; HTTP 500 repete com atraso registrando o código e HTTP 503 repete com atraso crescente (backoff exponencial), contabilizando todas as requisições realizadas.'
      ]
    },
    {
      version: '1.4.67',
      date: '2026-11-30',
      notes: [
        'Correção crítica no tratamento de erros HTTP 429 da brapi.dev (brapi.js): respostas 429 genéricas (como "Rate limit exceeded") agora são tratadas como limite temporário de velocidade e nunca mais pausam o app até o mês seguinte — o bloqueio mensal só é ativado em HTTP 402 ou quando a mensagem indicar explicitamente cota mensal/plano esgotado. Também foi adicionada pausa de 350 ms entre requisições sequenciais para evitar estouro de velocidade.',
        'Refinamentos no controle de cotações brapi.dev (brapi.js + index.html): aplicado piso mínimo de 30 min no intervalo calculado (acompanhando a renovação de dados da brapi.dev); erros individuais por ativo (ex.: HTTP 404) não derrubam mais a sincronização dos demais, entram no contador de consumo e gravam o horário da tentativa para evitar repetição a cada abertura; a consulta automática de fechamento agora respeita a consolidação pós-pregão (18h35), evitando gastar cota à toa às 18h05, em fins de semana ou na segunda antes das 10h quando o fechamento do último pregão já está salvo.'
      ]
    },
    {
      version: '1.4.66',
      date: '2026-11-30',
      notes: [
        'Melhorias nativas do app Android/Capacitor (sem alterar o PWA): botão Voltar nativo via @capacitor/app (funciona inclusive sem toque prévio na tela), downloads/compartilhamento nativos via @capacitor/filesystem + @capacitor/share para backups (.lgp/.db), notas PDF e relatórios IRPF (PDF/Excel), ciclo de vida nativo (appStateChange) para auto-bloqueio, proteção de tela real (FLAG_SECURE via @capacitor/privacy-screen) vinculada à preferência de ocultar valores no seletor de apps, Edge-to-Edge com SystemBars/safe-area e verificação de nova versão do APK a partir do changelog.js remoto.',
        'Build Android e segurança na exportação: adicionado workflow completo .github/workflows/android.yml (sincronizando versionName/versionCode com changelog.js e allowBackup=false), liberada a origem https://localhost no worker/workers.js e adicionado VACUUM após a sanitização de configuracoes_seguranca ao exportar o central.db individual (backup-restore.js).'
      ]
    },
    {
      version: '1.4.65',
      date: '2026-11-30',
      notes: [
        'Trava persistente de atualização da API brapi.dev baseada no banco de dados (brapi.js, positions.js e index.html): removida a trava de 30 s em memória (que zerava ao fechar e reabrir o app) e centralizado o bloqueio no horário da última sincronização salvo no SQLite (brapi_last_sync_iso) usando o intervalo calculado no Controle de Requisições. A trava vale em todos os botões de sincronização, persiste mesmo após fechar/reabrir o aplicativo ou trocar de aparelho sincronizado, exibe no cartão da Carteira quanto falta para a próxima atualização e impede chamadas simultâneas por duplo clique.'
      ]
    },
    {
      version: '1.4.64',
      date: '2026-11-30',
      notes: [
        'Correção definitiva em ativos.nome ao atualizar cotações (brapi.js + positions.js): substituído "INSERT OR REPLACE INTO cotacoes_atuais" por UPSERT ("ON CONFLICT(ticker) DO UPDATE"). No SQLite, o "OR REPLACE" da consulta externa sobrescrevia o "OR IGNORE" dentro do trigger trg_cotacoes_ensure_asset, apagando e recriando a linha do ativo com nome nulo e novo criado_em a cada atualização de cotação.'
      ]
    },
    {
      version: '1.4.63',
      date: '2026-11-30',
      notes: [
        'Preenchimento automático das tabelas ativos e cotacoes_atuais (database.js, notes-manager.js, brapi.js e positions.js): o campo ativos.nome agora é gravado automaticamente com o nome da empresa vindo da nota de corretagem (sem repetir o ticker no final) junto com ativos.atualizado_em, e toda atualização de cotação (brapi.dev ou manual) grava cotacoes_atuais.atualizado_em. Bancos já existentes são preenchidos de forma automática e idempotente ao abrir o app.',
        'Correção pontual em lançamento manual com número de nota informado (notes-manager.js): ajustada a verificação de duplicidade de nota para usar getNoteInSQLite().'
      ]
    },
    {
      version: '1.4.62',
      date: '2026-11-30',
      notes: [
        'Ajustes visuais pontuais (index.html + brapi.js): no resumo do controle da brapi.dev, o indicador foi ajustado para "Atualizações / dia" com valor enxuto (ex.: "83x"); na Central de Segurança, os cartões de Resumo e "Criptografia no Aparelho" agora exibem o texto descritivo em largura total abaixo do título e do selo, eliminando o desalinhamento em telas estreitas.'
      ]
    },
    {
      version: '1.4.61',
      date: '2026-11-30',
      notes: [
        'Controle de consumo da API brapi.dev (brapi.js + index.html): ao salvar o token, habilita Limite Mensal, Limite Diário e Tipo de Controle (Automático com Limite Diário = Limite Mensal ÷ 30 em modo somente leitura, ou Manual). Calcula automaticamente as requisições por ativo/dia e o intervalo mínimo no horário de pregão da B3 (10h–18h, seg–sex), liberando 1 consulta com o pregão fechado para obter o preço de fechamento quando houver cota diária disponível.',
        'Proteção e transparência de limite da brapi.dev: contabiliza requisições diárias e mensais, pergunta ao usuário antes de forçar uma atualização manual acima do limite configurado e trata o retorno da API quando o limite mensal chega ao fim (pausando atualizações automáticas e informando claramente o usuário).'
      ]
    },
    {
      version: '1.4.60',
      date: '2026-11-30',
      notes: [
        'Versão Android (Capacitor): o app agora também pode ser gerado como APK pelo GitHub Actions (android.yml + capacitor.config.json). No app nativo, "Sair" fecha o aplicativo de verdade e a biometria usa o BiometricPrompt do Android (native-bridge.js + lock-screen.js). O PWA continua igual. No APK, a agenda de proventos (dividendos.json) é baixada do GitHub Pages, com a cópia embutida como reserva offline (proventos.js + native-config.js).'
      ]
    },
    {
      version: '1.4.58',
      date: '2026-11-30',
      notes: [
        'Correção do app que não fechava de forma intermitente ao usar "Sair" ou o botão Voltar (navigation.js + lock-screen.js): após uma recarga, entradas antigas do histórico ficavam atrás da raiz e o Voltar reabria o app na tela de bloqueio. Agora o app limpa essas entradas ao iniciar, de modo que o próximo Voltar fecha o aplicativo.'
      ]
    },
    {
      version: '1.4.57',
      date: '2026-11-29',
      notes: [
        'Confirmação e exclusão inteligente de operações e notas (positions.js + notes-manager.js): excluir uma operação agora pede confirmação — se ela for a única da nota, oferece remover operação e nota juntas para liberar reimportação; se houver outros ativos na mesma nota, preserva a nota intacta. Excluir uma nota salva no histórico também passa a exigir confirmação listando quantas operações e ativos vinculados serão removidos.',
        'Reimportação inteligente de PDF ("Completar nota"): ao reimportar uma nota cujo número de controle já existe no banco, o app compara as operações do PDF com as já salvas e, caso falte algum ativo excluído por engano, envia para conferência somente as operações faltantes (preservando os demais ativos e o rateio original de taxas/IRRF).',
        'Restauração em 1 toque pelo PDF arquivado: ao abrir qualquer nota salva (pelo histórico ou pelos alertas da aba Conferência), o app verifica automaticamente o PDF guardado no banco e, se detectar operações ausentes, exibe o botão "Restaurar operações faltantes".'
      ]
    },
    {
      version: '1.4.56',
      date: '2026-11-29',
      notes: [
        'Correção do recarregamento inesperado ao usar "Sair" ou o último clique do botão Voltar (lock-screen.js + navigation.js): removida a chamada history.go(-(depth + 1)) na etapa final do encerramento, que voltava para uma entrada anterior do histórico do PWA e recarregava o app reabrindo o bloqueio biométrico. Agora o encerramento recua apenas as entradas da sessão atual (mesmo documento, identificado por NAV_SESSION_ID), tenta window.close() e mantém a tela "Sessão encerrada" estável caso o navegador bloqueie o fechamento automático.'
      ]
    },
    {
      version: '1.4.55',
      date: '2026-11-29',
      notes: [
        'Proteção contra operações em voo após "Sair" (database.js, google-drive.js, backup-restore.js, lock-screen.js, brapi.js e bootstrap.js): executeSafeAppExit marca isAppExited imediatamente no início do encerramento (deixando apenas gravações já enfileiradas concluírem cifradas), persistSQLiteToIndexedDB recusa novas gravações após a saída e applyRemoteDb, syncNow, restauração de backup, brapi.dev e a inicialização abortam de imediato se o usuário sair durante uma operação em andamento — evitando que o banco volte para a RAM ou seja regravado sem cifra.'
      ]
    },
    {
      version: '1.4.54',
      date: '2026-11-29',
      notes: [
        'Correção do botão Voltar no Android (Chrome/Edge PWA): cada navegação de aba/subtela ou abertura de overlay/modal grava um passo real durante o gesto do usuário (sem nunca chamar history.pushState dentro do popstate), evitando a intervenção anti-hijack do Chrome que fazia o botão Voltar funcionar só uma vez e fechar o app na segunda.',
        'Último clique do botão Voltar integrado ao botão Sair: ao retornar até a Carteira fixa e apertar Voltar novamente, o app abre exatamente a confirmação e a tela de encerramento seguro passo a passo do menu Sair (salvando pendências, limpando chave/bancos da memória e encerrando a janela).',
        'Ajustes de camadas: corrigido o fechamento do painel de sincronização (syncStatusPopover) pelo Voltar e elevado #customDialogModal para z-[200] para aparecer sempre acima da tela de bloqueio.'
      ]
    },
    {
      version: '1.4.53',
      date: '2026-11-29',
      notes: [
        'Botão Voltar controlado por array (navigation.js + bootstrap.js): tela inicial Carteira fixa na posição 0 + até 5 telas principais recentes sem duplicação (abas repetidas mudam de posição; apenas Carteira pode reaparecer nas recentes), subtelas voltam direto para a tela pai e o Voltar fecha primeiro modais, calculadora, visualizador de PDF e menu lateral — sem jamais navegar atrás da tela de bloqueio.',
        'Opção "Sair" no menu (abaixo de Configurações): após confirmação, exibe o progresso etapa a etapa do encerramento seguro (aguardando gravações pendentes no IndexedDB, removendo a chave do cofre e os bancos da memória / ocultando valores e encerrando a sessão com botão para reabrir).'
      ]
    },
    {
      version: '1.4.52',
      date: '2026-11-29',
      notes: [
        'Persistência serializada no IndexedDB (database.js + local-vault.js): todas as chamadas a persistSQLiteToIndexedDB agora passam por uma fila sequencial e capturam o contexto criptográfico uma única vez por gravação, eliminando o risco de gravações concorrentes deixarem central.db e daily.db em estados mistos (um cifrado e outro em claro).',
        'Consistência RAM × IndexedDB em restaurações (google-drive.js + backup-restore.js): syncVaultBiometrics e clearLocalVault após a gravação em applyRemoteDb e handleRestoreSQLiteFile foram isolados em try/catch não fatal, impedindo rollback indevido da memória depois que o novo banco já foi salvo no IndexedDB.'
      ]
    },
    {
      version: '1.4.51',
      date: '2026-11-29',
      notes: [
        'Cofre local atômico (prevenção de perda de dados): adicionados suspendLocalVault() e restoreLocalVault() em local-vault.js e setSettingsBatch() com rollback em database.js. Ao desativar a criptografia local, desativar o PIN, restaurar backup (.lgp ou Google Drive) ou excluir o banco local, os metadados do cofre só são removidos após o IndexedDB gravar com sucesso.',
        'Botão Voltar (popstate): listener movido para fora do DOMContentLoaded em bootstrap.js, garantindo resposta imediata mesmo durante o desbloqueio ou sincronização inicial.',
        'Polimento técnico e segurança: adicionadas regras CSS para a animação do modal da calculadora (animate-in / slide-in-from-bottom) e bloqueio de rolagem no fundo do menu (bottom-sheet-open), aviso console.warn no dispatcher de actions.js para ações desconhecidas e recomendação de PIN de 6+ dígitos para criptografia no aparelho.'
      ]
    },
    {
      version: '1.4.50',
      date: '2026-11-29',
      notes: [
        'Teclado e rótulos de PIN padronizados: o modal de confirmação (restauração, limpeza e exclusão) e o modal de ativação da criptografia no aparelho agora pedem explicitamente o PIN e abrem o teclado numérico, mantendo o teclado alfanumérico apenas para senhas de backup e sincronização.',
        'Modais adaptados ao teclado virtual (visualViewport): janelas de senha e confirmação (incluindo a 1ª sincronização com o Google Drive) ajustam automaticamente altura e posição acima do teclado no celular, evitando que botões ou campos fiquem encobertos.',
        'Organização de backup e documentação: removido o cartão duplicado de backup protegido da aba Segurança (centralizando exportação .lgp com ou sem senha em Banco de dados) e atualizado o README.md completo para a versão atual.'
      ]
    },
    {
      version: '1.4.49',
      date: '2026-11-28',
      notes: [
        'Central de segurança — Criptografia no aparelho (AES-256-GCM): nova opção para cifrar central.db e daily.db em repouso no IndexedDB (arquitetura de envelope com DEK aleatória e KEK derivada do PIN via PBKDF2-SHA256 310k iterações, compatível com biometria WebAuthn, fallback por PIN e reset de emergência).',
        'Central de segurança — Auto-bloqueio inteligente: bloqueio automático após tempo configurável de inatividade (1, 5, 15 ou 30 min), opção de bloquear imediatamente ao sair do app e cortina de privacidade no seletor de aplicativos.',
        'Backup local protegido por senha (.lgp): opção de exportar backups .lgp cifrados com senha (AES-256-GCM) e detecção/descriptografia automática na restauração, mantendo compatibilidade total com backups .lgp sem senha.'
      ]
    },
    {
      version: '1.4.48',
      date: '2026-11-28',
      notes: [
        'Conferência (Auditoria): incluído o IRRF Ret. Fonte no cálculo do valor líquido esperado das notas de corretagem, eliminando o falso aviso de divergência em notas de venda com retenção na fonte.',
        'Visualizador de nota salva: adicionada a linha "IRRF Ret. Fonte" no resumo financeiro ao abrir uma nota.'
      ]
    },
    {
      version: '1.4.47',
      date: '2026-11-28',
      notes: [
        'Painel de desempenho e saúde da carteira (nova tela no menu e atalho na Carteira): retorno real consolidado (ganho em aberto + vendas realizadas + proventos líquidos), Yield on Cost (12m e total), impacto percentual das taxas operacionais, ranking de maiores contribuidores positivos/negativos, gráfico diário de patrimônio (daily.db) e barras mensais de proventos.',
        'Diagnóstico de saúde da carteira: índice transparente (0–100), análise de concentração (maior ativo, Top 3 e setores com barras clicáveis), percentual de ativos classificados, idade das cotações, status de integridade do SQLite e alertas acionáveis em 1 toque.',
        'Padronização de rótulos: substituído "IRRF Dedo-duro (R$)" por "IRRF Ret. Fonte (R$)" na conferência de notas, inserção manual, detalhes de notas salvas, relatórios e exportação Excel.'
      ]
    },
    {
      version: '1.4.46',
      date: '2026-11-28',
      notes: [
        'Leitor de notas (SINACOR): corrigida a expressão regular de extração do IRRF ("dedo-duro") em note-parser.js (usando literais RegExp), eliminando a divergência na conferência de notas de venda com retenção de IRRF na fonte.'
      ]
    },
    {
      version: '1.4.45',
      date: '2026-11-28',
      notes: [
        'Banco de dados (schema v4): adicionada a coluna irrf (IRRF "dedo-duro") em notas_corretagem e operacoes com migração automática sem perda de dados e compatibilidade total com backups .lgp e Google Drive (v3 e v4).',
        'Importação e inserção manual: extração automática da linha "I.R.R.F. s/ operações" nas notas SINACOR (com proteção contra duplicidade na corretagem e rateio apenas sobre vendas), campo editável na conferência pré-salvamento, novo campo na Inserção Manual e exibição nos detalhes da nota salva.',
        'Relatório IRPF: abatimento automático do IRRF retido nas vendas contra o DARF devido dentro do mesmo ano-calendário (separando Operações Comuns e FIIs), cálculo do saldo restante para restituição no IRPF e inclusão da coluna IRRF no PDF e no Excel.'
      ]
    },
    {
      version: '1.4.44',
      date: '2026-11-28',
      notes: [
        'Relatórios IRPF (PDF): substituído o fluxo antigo de pop-up/impressão (window.open + window.print) por um gerador binário direto de PDF 1.4 em memória (download imediato igual ao Excel), eliminando PDFs de 0 bytes e travamentos no PWA instalado, com paginação controlada, numeração de páginas e repetição automática de cabeçalhos.'
      ]
    },
    {
      version: '1.4.43',
      date: '2026-11-28',
      notes: [
        'IRPF aprimorado — Bens e Direitos: classificação automática por Grupo e Código da Receita Federal (Ações 03/01, FIIs 07/03, ETFs 07/09, BDRs 04/04) com texto padrão de Discriminação pronto para copiar em 1 toque (individual ou tudo).',
        'IRPF aprimorado — Apuração mensal e Fichas: nova sub-aba de Apuração mensal com controle da isenção de R$ 20 mil em ações, compensação de prejuízo acumulado (separando Operações Comuns 15% e FIIs 20%), alerta de Day Trade e estimativa de DARF (Cód. 6015); Rendimentos separados em Isentos (Cód. 09/26/20) e Tributação Exclusiva (JCP Cód. 10), refletidos também no PDF e Excel (4 abas).'
      ]
    },
    {
      version: '1.4.42',
      date: '2026-11-28',
      notes: [
        'Evolução individual dos ativos: nova tela dedicada por papel (acessível em Ativos) com gráfico interativo de "Investido × Mercado" e "Preço médio × Cotação" integrado aos snapshots diários (daily.db), filtros de período (1S, 1M, 6M, 1A, Tudo) e troca rápida entre ativos.',
        'Linha do tempo unificada por ativo: reúne compras, vendas (com impacto no preço médio e resultado apurado) e proventos recebidos em ordem cronológica, além de indicadores de Yield on Cost, resultado realizado e taxas acumuladas.',
        'GitHub Actions: atualizado atualizar.yml para actions/checkout@v5 e actions/setup-java@v5 (removendo avisos de Node.js 20 depreciado).'
      ]
    },
    {
      version: '1.4.41',
      date: '2026-11-28',
      notes: [
        'Importação de notas (PDF): adicionada barra de progresso em tempo real exibindo o arquivo atual, contagem/percentual e resumo parcial durante a leitura em lote, além de estado "Salvando…" no botão de gravação no SQLite.',
        'Calendário de proventos: padronizado em duas linhas o cabeçalho dos cards de proventos ocultados ("Sem direito"), evitando quebra irregular em Dividendos.'
      ]
    },
    {
      version: '1.4.40',
      date: '2026-11-28',
      notes: [
        'Proventos: removidas menções técnicas ao arquivo interno nas mensagens da interface e padronizado o cabeçalho dos cards do calendário em duas linhas (evitando quebra do selo "A confirmar" em Dividendos e separação do "R$" no valor por cota).',
        'Notas salvas: reorganizado o card do histórico em duas faixas para evitar sobreposição entre número de controle, valor líquido e nome da corretora em telas estreitas.'
      ]
    },
    {
      version: '1.4.39',
      date: '2026-11-28',
      notes: [
        'Calendário de proventos: linguagem simplificada com rótulo "Data limite (data-com)", destaque quando apenas parte das cotas tinha direito na data limite e bloco recolhível "Ver quais" para inspecionar os proventos ocultados com a data limite e a data da compra.'
      ]
    },
    {
      version: '1.4.38',
      date: '2026-11-28',
      notes: [
        'Calendário de proventos: nova sub-aba em Proventos integrada ao dividendos.json, cruzando anúncios com a custódia exata na data-com, cálculo automático de bruto, IR de JCP (15%) e líquido estimado.',
        'Confirmação em 1 toque: pagamentos vencidos e previstos podem ser pré-preenchidos direto no formulário de proventos com detecção automática de itens já lançados e suporte a datas de pagamento "A definir".'
      ]
    },
    {
      version: '1.4.37',
      date: '2026-11-27',
      notes: [
        'Conferência da carteira: reorganizado o card de "Valor atualizado" em linhas alinhadas à direita para evitar corte de valores em telas estreitas.'
      ]
    },
    {
      version: '1.4.36',
      date: '2026-11-27',
      notes: [
        'Conferência da carteira: sub-aba renomeada para "Comparar saldo B3", removida a redundância do botão "Conferir" quando a quantidade já bate automaticamente e adicionada comparação somente leitura do valor atualizado (app × preço de fechamento da B3).'
      ]
    },
    {
      version: '1.4.35',
      date: '2026-11-27',
      notes: [
        'Conferência da carteira: nova tela no menu com auditoria automática do SQLite (saldo descoberto, divergência em notas, duplicidades, integridade física e pendências de organização).',
        'Batimento de custódia: comparação linha a linha por corretora com checklist local e importação offline de arquivos de posição (.xlsx e .csv da B3 ou corretoras) com detecção automática de colunas.'
      ]
    },
    {
      version: '1.4.34',
      date: '2026-11-27',
      notes: [
        'Interface mobile: corrigido o fundo e o contorno presos nos botões das barras de navegação e do topo ao restringir :hover a ponteiros com mouse, remover o backdrop-filter das barras fixas e evitar foco programático em interações por toque.'
      ]
    },
    {
      version: '1.4.33',
      date: '2026-11-27',
      notes: [
        'Segurança (CSP): removido unsafe-inline da diretiva script-src; o inicializador síncrono de tema foi extraído para src/js/core/theme-init.js sem causar flash visual.',
        'Modularização pura: todos os 178 handlers inline do HTML e dos templates JS foram migrados para delegação de eventos em src/js/ui/actions.js, zerando as 75 funções restantes em globalThis e corrigindo o clique na legenda do gráfico da carteira.'
      ]
    },
    {
      version: '1.4.32',
      date: '2026-11-27',
      notes: [
        'Arquitetura: eliminados todos os ciclos de importação entre módulos JavaScript com a criação dos módulos core/events.js, core/utils.js, core/refresh.js e core/backup-restore.js.',
        'PWA: novos módulos adicionados ao precache offline do service-worker.js com atualização do cache para o build 56.'
      ]
    },
    {
      version: '1.4.31',
      date: '2026-11-27',
      notes: [
        'Modularização: concluída a migração para ES Modules (import/export explícitos) em todos os módulos internos, removendo as 202 variáveis e funções desnecessárias do escopo global.',
        'Compatibilidade: mantidas em globalThis apenas as 75 funções chamadas diretamente por eventos inline no HTML e templates.'
      ]
    },
    {
      version: '1.4.30',
      date: '2026-11-27',
      notes: [
        'Modularização: concluída a remoção da ponte global nos módulos folha (sectors, pdf-reader, note-parser, encryption e excel-export), agora consumidos via import/export explícitos.',
        'Visual e automação: reintegradas as classes Tailwind faltantes em assets/tailwind.css e aplicado controle de concorrência com alinhamento seguro de branch no workflow de dividendos.'
      ]
    },
    {
      version: '1.4.29',
      date: '2026-11-27',
      notes: [
        'Modularização: positions.js agora importa calculateConsolidatedPositions diretamente de calculations.js, removendo essa dependência global sem alterar a lógica dos cálculos.'
      ]
    },
    {
      version: '1.4.28',
      date: '2026-11-27',
      notes: [
        'Calculadora: substituído o uso de Function() por um avaliador matemático próprio, compatível com a política de segurança (CSP), corrigindo a execução do botão = sem liberar unsafe-eval.'
      ]
    },
    {
      version: '1.4.27',
      date: '2026-11-26',
      notes: [
        'Calculadora: modal reposicionado para ficar acima da barra de navegação; em telas menores, o conteúdo passa a rolar internamente para manter os botões Cancelar e Salvar acessíveis.',
      ]
    },
    {
      version: '1.4.26',
      date: '2026-11-26',
      notes: [
        'Estrutura: scripts próprios do aplicativo convertidos para ES Modules, com ponto único de entrada e dependências carregadas em ordem controlada.',
        'Compatibilidade: APIs compartilhadas preservadas para os eventos do HTML e integração entre módulos; inicializador síncrono do tema mantido para evitar flash visual.',
        'PWA: novo ponto de entrada incluído no precache para garantir o carregamento offline dos módulos.'
      ]
    },
    {
      version: '1.4.25',
      date: '2026-11-26',
      notes: [
        'Sincronização: corrigido o fechamento prematuro do banco em applyRemoteDb e adicionada proteção para preservar a conexão do Drive e impedir upload vazio caso o navegador limpe o IndexedDB.',
        'Conflitos: snapshots diários e atualizações automáticas de cotações não sobrescrevem mais edições feitas em outro aparelho; backups de conflito agora mantêm até 5 versões.',
        'Armazenamento e PWA: adicionado tratamento de abort/cota no IndexedDB, alinhamento atômico entre HTML e scripts no Service Worker e inclusão das classes Tailwind faltantes.'
      ]
    },
    {
      version: '1.4.24',
      date: '2026-11-26',
      notes: [
        'Estrutura: todos os scripts restantes do index.html foram separados em módulos por responsabilidade em src/js/ (core, ui, portfolio, notes, reports, dividends, security, sync e pwa), mantendo inline no HTML apenas o script de tema.',
        'PWA: todos os novos módulos foram incluídos no precache offline do service-worker.js com atualização do cache para o build 48.'
      ]
    },
    {
      version: '1.4.23',
      date: '2026-11-26',
      notes: [
        'Relatórios: utilitários de geração de planilhas Excel foram extraídos para src/js/reports/excel-export.js. A montagem dos dados financeiros e o download permanecem no index.html.'
      ]
    },
    {
      version: '1.4.22',
      date: '2026-11-25',
      notes: [
        'Sincronização: corrigido o fluxo de compactação gzip dos backups para consumir os dados durante a escrita, evitando bloqueio ao enviar ou receber dados.',
        'Compatibilidade: mantidos os formatos criptografados LGY0 e LGY1 e os parâmetros existentes de derivação de chave e AES-GCM.'
      ]
    },
    {
      version: '1.4.21',
      date: '2026-11-25',
      notes: [
        'Estrutura: primitivas de derivação de chave, hash SHA-256, compactação e criptografia AES-GCM separadas em src/js/security/encryption.js, preservando o formato dos backups existentes.',
        'PWA: o módulo de criptografia foi incluído no carregamento e no cache offline; a interface e a orquestração do Google Drive permanecem no código principal.'
      ]
    },
    {
      version: '1.4.20',
      date: '2026-11-25',
      notes: [
        'Estrutura: interpretação financeira de notas de corretagem SINACOR separada em src/js/notes/note-parser.js, mantendo extração, conferência, identificação da corretora e rateio das taxas.',
        'PWA: o novo módulo de interpretação foi incluído no carregamento e no cache offline.'
      ]
    },
    {
      version: '1.4.19',
      date: '2026-11-25',
      notes: [
        'Estrutura: leitura de texto e renderização das páginas de PDFs separadas em src/js/notes/pdf-reader.js, mantendo a interpretação financeira das notas no módulo principal.',
        'PWA: o novo leitor de PDFs foi incluído no carregamento e no cache offline.'
      ]
    },
    {
      version: '1.4.18',
      date: '2026-11-25',
      notes: [
        'Estrutura: isolados em src/js/portfolio/calculations.js os cálculos consolidados de custódia, preço médio, custo da posição, resultado realizado, rentabilidade e proventos por ativo.',
        'Manutenção: a consulta SQLite permanece na camada principal; o novo módulo recebe os dados consultados e devolve os resultados, preservando a lógica existente.'
      ]
    },
    {
      version: '1.4.17',
      date: '2026-11-25',
      notes: [
        'Sincronização: ao abrir o aplicativo, a reconciliação com o Google Drive agora termina antes da captura patrimonial diária e da atualização automática das cotações, evitando que alterações locais de inicialização prevaleçam sobre a versão mais recente da nuvem.',
        'Histórico patrimonial: a fotografia diária não é regravada quando investimento, valor de mercado e proventos recebidos permanecem iguais, evitando alterações e uploads desnecessários.'
      ]
    },
    {
      version: '1.4.16',
      date: '2026-11-24',
      notes: [
        'Estrutura: os arquivos da classificação setorial agora ficam juntos em src/js/portfolio: sectors-data.js contém a base da B3 e sectors.js contém as funções de classificação.',
        'PWA: corrigidos os caminhos no HTML, no Service Worker e no gerador da base setorial; removida a referência ao antigo setores.js da raiz.'
      ]
    },
    {
      version: '1.4.15',
      date: '2026-11-24',
      notes: [
        'Estrutura: iniciada a modularização JavaScript. A classificação setorial foi separada em um módulo ES, preservando as regras manuais, o cadastro da B3 e as classificações automáticas.',
        'PWA: o novo módulo setorial foi incluído no cache inicial para manter o funcionamento também sem conexão.'
      ]
    },
    {
      version: '1.4.14',
      date: '2026-11-24',
      notes: [
        'Backup na nuvem: o Ledgerly mantém somente um arquivo de sincronização no Google Drive; após uma sincronização ou restauração bem-sucedida, cópias duplicadas são removidas.',
        'Restauração: agora é possível escolher entre um arquivo local .lgp e o Google Drive. A restauração da nuvem exige a senha de criptografia e valida o conjunto dos dois bancos antes de substituir os dados locais.',
        'Limpeza: é possível apagar somente os dados deste aparelho, preservando o backup da nuvem, ou apagar os dados locais e também todos os backups Ledgerly do Google Drive. A sincronização é desconectada para evitar recriação automática do backup excluído.'
      ]
    },
    {
      version: '1.4.13',
      date: '2026-11-24',
      notes: [
        'Backup: o conjunto completo dos bancos agora usa a extensão .lgp, identificando o pacote Ledgerly e evitando confusão com um arquivo SQLite individual; a restauração de pacotes antigos .db continua aceita.',
        'Banco de dados: adicionada exportação individual de central.db e daily.db para consulta em programas SQLite. A cópia individual do central.db não inclui configurações de segurança ou credenciais.',
        'Primeiro acesso: a tela de boas-vindas agora oferece Restaurar banco de dados em destaque, antes das opções para criar uma carteira e configurar PIN ou sincronização.'
      ]
    },
    {
      version: '1.4.12',
      date: '2026-11-24',
      notes: [
        'Banco de dados: separação concluída em central.db (carteira) e daily.db (histórico patrimonial), ambos iniciados vazios; dados e configurações anteriores não foram migrados nem guardados localmente, conforme a opção escolhida.',
        'Sincronização: os dois bancos agora são enviados e restaurados juntos, com manifesto, versões de schema e hashes de integridade; a cópia antiga do Google Drive permanece separada e não é sobrescrita.',
        'Backup e restauração: o arquivo local agora contém o conjunto completo dos dois bancos SQLite.'
      ]
    },
    {
      version: '1.4.11',
      date: '2026-11-24',
      notes: [
        'Banco de dados: preparada a migração segura para o novo schema SQLite, com cadastro central de ativos, integridade referencial e preservação dos dados anteriores.',
        'Patrimônio: criada a estrutura de histórico diário consolidado e detalhado por ativo, com backup pré-migração e validação antes da substituição do banco.'
      ]
    },
    {
      version: '1.4.10',
      date: '2026-11-22',
      notes: [
        'Navegação: a barra inferior agora acompanha automaticamente as cores dos temas Padrão, Escuro e Claro.',
        'Navegação: o Bottom Sheet, seu cabeçalho, botão de fechar e itens do menu também se adaptam ao tema selecionado, mantendo o destaque verde da seção ativa.'
      ]
    },
    {
      version: '1.4.9',
      date: '2026-11-22',
      notes: [
        'Navegação mobile: corrigido o posicionamento do Bottom Sheet para ocupar toda a largura e ficar ancorado na parte inferior.',
        'Navegação mobile: o painel e o backdrop ficam realmente invisíveis e sem interação quando o menu está fechado.',
        'Layout: reservado espaço adicional no final do conteúdo rolável para a barra inferior e a área segura do dispositivo.'
      ]
    },
    {
      version: '1.4.8',
      date: '2026-11-22',
      notes: [
        'Navegação mobile: removido o botão de menu do cabeçalho e adicionada uma barra inferior fixa com cinco ícones, sem legendas.',
        'Navegação mobile: o menu completo agora abre em um painel deslizante de baixo para cima, com fundo de fechamento, alça, botão fechar e destaque da seção ativa.',
        'Layout: adicionada margem inferior ao conteúdo para evitar que a barra fixa cubra os controles e o final das telas.',
        'Estrutura: padronizado o caminho do CSS de entrada em src/input.css e removidos arquivos residuais.'
      ]
    },
    {
      version: '1.4.7',
      date: '2026-11-21',
      notes: [
        'Relatório IRPF: incluído o preço médio de aquisição por ativo nas posições de 31/12 do ano anterior e do ano selecionado, na tela, no PDF e na planilha Excel. O custo total permanece como valor patrimonial de referência.',
        'Sincronização: o LED laranja agora pulsa somente durante uma sincronização efetiva. Quando há apenas alterações pendentes, o LED permanece laranja e estático.'
      ]
    },
    {
      version: '1.4.6',
      date: '2026-11-21',
      notes: [
        'Cabeçalho: o status textual foi substituído por um indicador LED discreto. Verde indica sincronização concluída, laranja indica processo ou alterações pendentes, vermelho indica erro ou conflito e cinza indica modo offline ou Google Drive desconectado.',
        'Ao tocar no LED, um painel mostra conexão com a internet, estado do Google Drive, situação dos dados, horário da última sincronização concluída e acesso para configurar ou tentar sincronizar novamente.'
      ]
    },
    {
      version: '1.4.5',
      date: '2026-11-19',
      notes: [
        'Menu lateral: removido o escurecimento da camada sobre a aplicação. O fundo ao redor do menu agora é totalmente transparente, mantendo o toque fora para fechar.'
      ]
    },
    {
      version: '1.4.4',
      date: '2026-11-19',
      notes: [
        'Menu lateral: corrigida a sobreposição para que o menu e o fundo escurecido apareçam sempre à frente dos cartões, gráficos e demais blocos da tela.'
      ]
    },
    {
      version: '1.4.3',
      date: '2026-11-19',
      notes: [
        'Menu lateral retrátil: a navegação principal saiu da barra inferior e agora abre pelo botão de menu no topo, com acesso a Carteira, Ativos, Adicionar ativos, Relatórios, Proventos e Configurações.',
        'Relatórios: o seletor de ano-calendário agora começa na primeira compra registrada e inclui o ano atual no topo como prévia do exercício seguinte.'
      ]
    },
    {
      version: '1.4.2',
      date: '2026-11-14',
      notes: [
        'Configurações → APIs agora abre a lista “APIs & Integrações”, com o cartão da brapi.dev (Configurado / Não configurado) e espaço para futuras integrações.',
        'Tela da brapi.dev: link “Cadastre-se na brapi.dev” logo abaixo do campo da chave, para quem ainda não tem um token (abre o site em uma nova aba).'
      ]
    },
    {
      version: '1.4.1',
      date: '2026-11-13',
      notes: [
        'Corrigido o falso “Não informada” na rosca por corretora: ativos sem cotação agora usam o último preço negociado (pela data da operação), o mesmo valor em todas as visões.',
        'Rosca por ativo mostra até 8 ativos; “Outros” só aparece acima disso e abre a lista do que está agrupado.',
        'Meus ativos: o contador (“7 de 7 ativos”) e o “Limpar” ficam numa linha própria e não saem mais da tela ao usar os filtros Todas e Encerradas.',
        'Rosca por corretora mostra “Sem corretora” apenas quando há operações realmente sem corretora, e ao tocar abre Meus ativos só com elas.'
      ]
    },
    {
      version: '1.4.0',
      date: '2026-11-13',
      notes: [
        'Nova visão “Por setor” em Meus ativos, com a classificação setorial da B3: toque numa fatia para ver só os ativos daquele setor.',
        'Cada ativo mostra setor e subsetor. Para empresas novas ou que mudaram de setor, toque no setor e escolha o correto (vale para todas as classes da empresa). Fundos, ETFs e BDRs ficam em grupos próprios.',
        'Importação de notas de outras corretoras corrigida (BTG Pactual): taxas de liquidação e de transferência de ativos, número e data do pregão e nome completo da corretora.'
      ]
    },
    {
      version: '1.3.1',
      date: '2026-11-10',
      notes: [
        'Gráfico da Carteira: o eixo agora termina em “Atual” (última cotação conhecida) e a linha tracejada sai da data da última compra até ele, mesmo quando você compra no dia da atualização das cotações.',
        'Os balões do gráfico somem sozinhos depois de alguns segundos.'
      ]
    },
    {
      version: '1.3.0',
      date: '2026-11-09',
      notes: [
        'Gráfico da Carteira simplificado: a linha do investido segue as datas das suas compras e o último ponto é o patrimônio atual (último preço conhecido). O banco não guarda mais pontos diários.',
        'O filtro "Desde o início" agora é o primeiro da lista.',
        'Notas de corretagem: novo botão com o ícone de olho (Ver nota) mostra as operações, as taxas e o PDF original, com opção de baixar.',
        'Barra de menu inferior refeita: agora ela fica fora da área de rolagem, então não se desloca mais ao detalhar um ativo em Meus ativos.'
      ]
    },
    {
      version: '1.2.0',
      date: '2026-11-07',
      notes: [
        'Carteira com gráfico de evolução: linha do investido e do patrimônio, com filtros de período (1 semana até Desde o início).',
        'Bloco de cotações logo abaixo do gráfico: toque nele para atualizar e veja o horário da última atualização.',
        'Meus ativos: a composição da carteira e a lista de posições ficam na mesma tela, aberta pelo botão Ver mais.',
        'O histórico do patrimônio começa no dia em que você abre o app, um ponto por dia, e fica guardado no banco de dados (vai para o Drive e para os backups). A linha do investido vem das suas operações.'
      ]
    },
    {
      version: '1.1.0',
      date: '2026-11-07',
      notes: [
        'Login do Google uma única vez: o app renova o acesso sozinho e não pede mais para escolher a conta a cada abertura.',
        'A sincronização agora acontece logo ao abrir o app, sem precisar tocar na tela.'
      ]
    },
    {
      version: '1.0.0',
      date: '2026-11-07',
      notes: [
        'Sincronização com o Google Drive: o banco é criptografado com a sua senha e fica igual em todos os seus aparelhos.',
        'Conflitos de sincronização: vale a alteração mais recente ou você decide (Configurações → Banco de dados → Sincronização).',
        'Corretora em cada nota, operação e provento, com filtros nas posições, notas e proventos.',
        'Proventos: janela para lançar e gráfico com os últimos 12 meses.',
        'Início redesenhado: patrimônio em destaque, gráfico por ativo ou por corretora e menu com Posições.',
        'Temas: Padrão, Escuro e Claro (Configurações → Temas).',
        'Configurações reorganizadas: Banco de dados, Segurança, APIs e Temas.'
      ]
    }
  ]
};
