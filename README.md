# Ledgerly Pro

O **Ledgerly Pro** é um aplicativo web progressivo (PWA) desenvolvido para o controle, acompanhamento, conferência e declaração de carteiras de investimentos na bolsa brasileira (B3). Ele foi projetado com foco em privacidade total, funcionamento offline e automação das tarefas mais repetitivas do investidor.

---

## Para que serve

Acompanhar uma carteira na B3 normalmente exige escolher entre dois extremos: manter planilhas manuais que dão trabalho para atualizar a cada pregão ou usar plataformas de terceiros que cobram mensalidade e armazenam todo o seu patrimônio em servidores externos.

O **Ledgerly Pro** resolve esse problema oferecendo uma ferramenta pessoal e independente para:

* **Centralizar múltiplos ativos e corretoras:** acompanhar Ações, Units, FIIs, FIAGROs, ETFs e BDRs em uma ou várias corretoras no mesmo lugar.
* **Automatizar cálculos de carteira:** recalcular preço médio, resultado em aberto, lucro realizado em vendas e retorno total com proventos a cada operação.
* **Acompanhar proventos recebidos e previstos:** cruzar automaticamente a agenda da B3 com os papéis da sua carteira, já diferenciando dividendos isentos e JCP com retenção de 15% de IR.
* **Facilitar a conferência e o IRPF:** auditar lançamentos, comparar posições com o extrato da B3 e gerar relatórios auxiliares prontos para declaração em PDF e Excel.
* **Manter controle total dos dados:** guardar suas informações financeiras apenas no seu próprio aparelho, com criptografia ponta a ponta opcional no aparelho e no seu Google Drive pessoal.

---

## Como funciona na prática

O aplicativo segue a filosofia **local-first** (primeiro no dispositivo). Toda a inteligência e o armazenamento acontecem diretamente no seu celular ou computador, usando a internet apenas para buscar dados públicos de mercado ou sincronizar o seu backup pessoal.

### 1. Dois bancos SQLite locais (`central.db` e `daily.db`)
Em vez de depender de um servidor remoto, o aplicativo executa o **SQLite** diretamente dentro do navegador, separando os dados em dois bancos independentes:
* **`central.db`:** armazena notas de corretagem, operações, proventos, corretoras, classificações setoriais e preferências.
* **`daily.db`:** registra fotografias diárias da evolução patrimonial para alimentar os gráficos históricos sem pesar o banco principal.
* **Uso 100% offline:** você pode abrir o app sem conexão à internet e consultar carteira, relatórios, notas salvas e histórico normalmente.

### 2. Importação de notas de corretagem (Padrão SINACOR) e inserção manual
O Ledgerly Pro lê arquivos PDF de notas de corretagem no padrão SINACOR (validado com BB Investimentos e BTG Pactual e compatível com corretoras no padrão B3) e extrai automaticamente:
* Corretora (identificada pelo CNPJ), número da nota e data do pregão;
* Tickers negociados, unificando automaticamente lote padrão e mercado fracionário (como `PETR4` e `PETR4F`);
* Quantidades, preços unitários, taxas CBLC, emolumentos/Bovespa, corretagem e **IRRF Ret. Fonte**;
* Conferência automática dos valores lidos contra o valor líquido impresso na nota, com tela de revisão pré-salvamento, calculadora embutida e arquivamento do PDF original para consulta futura.

Também é possível lançar operações manualmente com os mesmos campos (incluindo corretora, taxas e IRRF Ret. Fonte).

### 3. Proventos e calendário da B3
Uma rotina automatizada atualiza diariamente a agenda de dividendos e JCP anunciados na B3 (`dividendos.json`). Quando há conexão, o aplicativo baixa a agenda atualizada (mantendo cópia local offline) e faz o cruzamento com a sua carteira:
* **Recebidos × Previstos:** separa o histórico de proventos já lançados da previsão de próximos pagamentos elegíveis pela data de compra.
* **Cálculo líquido automático:** aplica automaticamente a alíquota de **15% de IR** sobre eventos de **JCP**, exibindo valor bruto, imposto e valor líquido.
* **Confirmação em 1 toque:** permite transformar um evento previsto do calendário em lançamento confirmado de provento.

### 4. Atualização de cotações e evolução individual por ativo
Quando conectado, o app atualiza as cotações de mercado usando um token pessoal opcional da **brapi.dev** (mantendo a última cotação em cache para uso offline). Além da visão consolidada por posição, setor e corretora, cada ativo conta com uma tela dedicada de **Evolução individual**, reunindo gráfico de preço médio × cotação × patrimônio e linha do tempo completa de compras, vendas e proventos.

### 5. Painel de Desempenho e Saúde da Carteira
* **Desempenho:** apresenta o resultado real consolidado (ganho em aberto + resultado realizado em vendas + proventos líquidos), *Yield on Cost* (12 meses e total), impacto percentual das taxas operacionais, ranking de maiores contribuidores positivos e detratores, evolução patrimonial diária e gráfico mensal de proventos.
* **Saúde:** calcula um índice transparente de saúde da carteira (0 a 100) com análise de concentração por ativo e setor, cobertura de classificação setorial, idade das cotações, verificação física de integridade do SQLite e alertas acionáveis em 1 toque.

### 6. Conferência e conciliação com a B3
A aba **Conferência** executa uma auditoria automática sobre todas as operações, notas salvas e integridade dos bancos, apontando eventuais divergências (como vendas acima do saldo, duplicidades ou diferenças no líquido da nota). Também permite importar o arquivo de posição da Área do Investidor da B3 (CSV, Excel ou PDF) para comparar quantidades linha a linha com a carteira do app.

### 7. Relatórios e Auxiliar de IRPF (PDF e Excel)
A aba **Relatórios** organiza os dados do ano-calendário selecionado no formato utilizado na declaração anual:
* **Bens e Direitos:** posição em 31/12 com Grupo/Código da Receita e texto de discriminação pronto para copiar por ativo ou em bloco.
* **Rendimentos:** separação por ficha (Dividendos, Rendimentos de FIIs, Lucro Isento em Ações e JCP com IR retido).
* **Apuração mensal de vendas:** aplica a regra de isenção de R$ 20.000/mês em vendas de ações no mercado à vista, carrega prejuízos acumulados entre meses/anos (separando Operações Comuns e FIIs/FIAGRO), abate automaticamente o **IRRF Ret. Fonte** dentro do mesmo ano-calendário, estima o **DARF (Cód. 6015)** e sinaliza possíveis operações de Day Trade.
* **Exportação offline:** gera diretamente no aparelho um relatório completo em **PDF** (download direto) e uma planilha **Excel (`.xlsx`)** com 4 abas.

> **Importante:** os relatórios fiscais do Ledgerly Pro têm caráter auxiliar e educativo. Confira sempre os valores com os informes oficiais das suas corretoras e instituições escrituradoras antes de enviar a declaração ou emitir DARFs.

---

## Segurança e privacidade

A privacidade financeira é um pilar central do projeto:

* **Sem cadastro e sem servidor central:** o aplicativo não exige conta, e-mail ou CPF, e nenhum dado da sua carteira passa por servidores próprios do app.
* **Central de Segurança:**
  * **PIN de acesso** protegido com **PBKDF2-SHA256** e bloqueio progressivo contra tentativas incorretas.
  * **Biometria nativa (WebAuthn):** desbloqueio por impressão digital ou reconhecimento facial do dispositivo, mantendo o PIN numérico como alternativa.
  * **Criptografia no aparelho (AES-256-GCM):** opção para cifrar `central.db` e `daily.db` em repouso no IndexedDB com chave vinculada ao seu PIN.
  * **Auto-bloqueio inteligente e cortina de privacidade:** travamento automático por inatividade (1, 5, 15 ou 30 minutos), bloqueio opcional ao sair do app e ocultação da tela no seletor de aplicativos, além do **Modo Privacidade** no topo do app.
* **Sincronização criptografada no Google Drive:** opcionalmente, o app sincroniza os bancos cifrados ponta a ponta (`AES-256-GCM` antes do envio) na pasta oculta `appDataFolder` da sua própria conta Google, com detecção e resolução de conflitos entre dispositivos.
* **Backups locais sob seu controle:** na aba **Banco de dados**, você pode exportar e restaurar pacotes completos `.lgp` **protegidos por senha (AES-256-GCM)** ou sem senha, além de baixar `central.db` e `daily.db` separadamente para consulta externa.

---

## Experiência como aplicativo (PWA)

Por ser um **Progressive Web App (PWA)**, o Ledgerly Pro pode ser instalado diretamente na tela inicial do Android, iOS ou computador sem depender de lojas de aplicativos. Depois de instalado, funciona em tela cheia com ícone próprio, temas personalizáveis e atualizações gerenciadas pelo Service Worker.

---

## Resumo dos principais recursos

* Controle multiativo (Ações, Units, FIIs, FIAGROs, ETFs e BDRs) e multicorretora.
* Dois bancos SQLite locais (`central.db` e `daily.db`) com funcionamento 100% offline.
* Importação automatizada de notas SINACOR (com IRRF Ret. Fonte, revisão pré-salvamento e arquivo do PDF) e lançamento manual.
* Agenda diária de dividendos e JCP cruzada com a carteira, com cálculo automático de 15% de IR no JCP.
* Cotações via brapi.dev (opcional) e tela de evolução individual por ativo.
* Painel de Desempenho e Saúde da Carteira com retorno real consolidado, YoC, custos e alertas acionáveis.
* Auditoria automática e conciliação de custódia com extrato da B3 (CSV/Excel/PDF).
* Relatórios auxiliares de IRPF (Bens e Direitos, Rendimentos, Apuração Mensal e DARF) com exportação offline em PDF e Excel.
* Central de Segurança com PIN, biometria WebAuthn, criptografia em repouso no aparelho, auto-bloqueio, sync criptografado no Google Drive e backup `.lgp` protegido por senha.
