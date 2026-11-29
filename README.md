# Ledgerly Pro

O **Ledgerly Pro** é um aplicativo web progressivo (PWA) desenvolvido para o controle, acompanhamento, análise e organização fiscal de carteiras de investimentos na bolsa brasileira (B3). Ele foi projetado com foco em privacidade total, funcionamento offline e automação das tarefas mais repetitivas do investidor — cobrindo **Ações, Units, FIIs, FIAGROs, ETFs e BDRs**.

---

## Para que serve

Acompanhar uma carteira de renda variável na B3 normalmente exige escolher entre dois extremos: manter planilhas manuais que dão trabalho para atualizar a cada operação ou usar plataformas de terceiros que cobram mensalidade e armazenam todo o seu patrimônio em servidores externos.

O **Ledgerly Pro** resolve esse problema oferecendo uma ferramenta pessoal e independente para:

* **Centralizar movimentações:** registrar compras, vendas, taxas operacionais e IRRF retido na fonte em um histórico organizado, com suporte a múltiplas corretoras.
* **Acompanhar a evolução da carteira:** visualizar rapidamente quantidades, preço médio, valor investido, posição atualizada e a trajetória individual de cada ativo.
* **Prever o fluxo de proventos:** saber exatamente quanto e quando você vai receber em dividendos, Juros sobre Capital Próprio (JCP) e rendimentos de FIIs, sem precisar consultar site por site.
* **Avaliar desempenho e saúde:** medir o retorno real consolidado, o impacto das taxas e o nível de concentração por ativo e setor.
* **Facilitar o IRPF:** organizar bens e direitos, rendimentos por ficha da Receita Federal e apuração mensal de vendas e DARF, com exportação direta em PDF e Excel.
* **Manter controle total dos dados:** guardar suas informações financeiras criptografadas apenas no seu próprio aparelho e, se desejar, no seu Google Drive pessoal.

---

## Como funciona na prática

O aplicativo segue a filosofia **local-first** (primeiro no dispositivo). Toda a inteligência, os cálculos e o armazenamento acontecem diretamente no seu celular ou computador, usando a internet apenas para buscar dados públicos de mercado ou realizar o seu backup pessoal.

### 1. Banco de dados local (SQLite)
Em vez de enviar suas transações para um servidor remoto, o aplicativo executa o **SQLite** diretamente dentro do navegador, dividido em dois bancos locais:
* **`central.db`:** armazena notas de corretagem, operações, proventos, setores e configurações da carteira.
* **`daily.db`:** registra fotografias diárias do patrimônio para alimentar os gráficos de evolução histórica.
* **Uso 100% offline:** você pode abrir o app no avião, no metrô ou sem sinal de internet e consultar toda a sua carteira, relatórios e gráficos normalmente.

### 2. Importação de notas de corretagem (Padrão SINACOR)
Lançar operações manualmente toma tempo e gera erros de digitação. O Ledgerly Pro lê notas de corretagem em PDF no padrão SINACOR (além de permitir inserção manual) e extrai automaticamente:
* Os códigos dos ativos negociados (tickers), unificando lote padrão e fracionário (por exemplo, `PETR4` e `PETR4F`);
* As quantidades compradas ou vendidas, preços unitários e data do pregão;
* As taxas operacionais (CBLC, Bovespa/Emolumentos e Corretagem) e o **IRRF Ret. Fonte**;
* A identificação automática da corretora pelo CNPJ.

Antes de gravar, o aplicativo exibe uma tela de conferência com calculadora embutida, compara automaticamente o total calculado com o valor líquido impresso na nota, arquiva o PDF original para consulta futura e recalcula o **preço médio** de cada papel.

### 3. Cruzamento automático de dividendos, JCP e rendimentos
Uma rotina automatizada atualiza diariamente a agenda de proventos anunciados na B3. Quando há conexão à internet, o aplicativo baixa essa lista atualizada (guardando uma cópia local para uso offline) e faz o cruzamento direto com os ativos da sua carteira:
* **Filtragem inteligente:** exibe apenas os proventos referentes aos papéis que você realmente possui.
* **Calendário completo:** mostra Data Com, Data Ex e data prevista de pagamento em ordem cronológica.
* **Cálculo líquido automático:** multiplica o valor unitário pela sua quantidade de ativos e aplica automaticamente a retenção de **15% de Imposto de Renda** sobre eventos de **JCP**, diferenciando claramente o valor bruto do valor líquido que vai cair na conta.

### 4. Painel de desempenho e saúde da carteira
Para ir além do saldo do dia, o aplicativo reúne indicadores analíticos em duas visões:
* **Desempenho:** retorno real consolidado (ganho em aberto + resultado realizado em vendas + proventos líquidos), *Yield on Cost* (12 meses e total), evolução patrimonial diária, proventos mensais, ranking de maiores contribuidores positivos e detratores e raio-X de custos operacionais.
* **Saúde da carteira:** índice de saúde (0 a 100), análise de concentração por ativo (maior papel e Top 3) e por setor da B3, idade das cotações, integridade do SQLite e alertas acionáveis com atalhos diretos para correção.

### 5. Evolução individual, auditoria e conciliação B3
* **Evolução por ativo:** cada papel conta com uma tela dedicada exibindo gráfico de preço médio × cotação × patrimônio e linha do tempo completa de compras, vendas e proventos.
* **Conferência e Auditoria:** verifica automaticamente a integridade do banco de dados e o fechamento financeiro das notas salvas, além de permitir comparar sua carteira com o extrato de posição da B3 (CSV, Excel ou PDF) para detectar divergências de quantidade.

### 6. Relatórios e Auxiliar de IRPF
A aba de relatórios organiza o ano-calendário seguindo a estrutura da Receita Federal:
* **Bens e Direitos:** classifica automaticamente cada ativo no Grupo e Código da Receita (`03/01` Ações, `07/03` FIIs, `07/02` FIAGRO, `07/09` ETFs, `04/04` BDRs) e gera o texto padrão de **Discriminação** (com quantidade, preço médio, custo total e corretora) pronto para copiar em um toque.
* **Rendimentos por ficha:** separa automaticamente **Rendimentos Isentos e Não Tributáveis** (Dividendos, Rendimentos de FII e lucros isentos em ações) de **Tributação Exclusiva/Definitiva** (JCP bruto, IR retido e valor líquido).
* **Apuração mensal e DARF:** controla o limite de isenção de **R$ 20.000/mês** em vendas de ações no mercado à vista, transporta automaticamente **prejuízo acumulado** entre meses e anos, abate o **IRRF Ret. Fonte** dentro do mesmo ano-calendário, estima o DARF devido (Cód. `6015`) e sinaliza possíveis operações de Day Trade.
* **Exportação offline direta:** gera **PDF** (em memória, sem depender de impressão do navegador) e **Excel (`.xlsx` em 4 abas)** com um toque.

> **Nota:** Os relatórios de IRPF são ferramentas auxiliares baseadas nos lançamentos cadastrados no aplicativo e não substituem os informes oficiais das corretoras nem a conferência final no programa da Receita Federal.

### 7. Atualização de cotações
As cotações podem ser atualizadas diretamente pelo aplicativo utilizando um token pessoal opcional da **brapi.dev**. Caso você esteja sem internet ou prefira não configurar o token, o sistema continua exibindo a última cotação salva em cache (ou o último preço negociado), sem travar a interface.

---

## Segurança e privacidade

A proteção dos seus dados financeiros é um pilar central do projeto, reunida na **Central de Segurança**:

* **Sem cadastro e sem servidor central:** o aplicativo não pede e-mail, senha ou CPF para funcionar, e nenhum dado da sua carteira trafega por servidores próprios do app.
* **PIN e Biometria:** suporte a bloqueio por PIN (protegido com PBKDF2-SHA256) e autenticação biométrica nativa do dispositivo (impressão digital ou reconhecimento facial via WebAuthn).
* **Criptografia em repouso no aparelho:** opção de cifrar `central.db` e `daily.db` localmente no IndexedDB com **AES-256-GCM**, garantindo que os dados permaneçam protegidos mesmo no armazenamento do navegador.
* **Auto-bloqueio inteligente e privacidade visual:** trava automática após tempo configurável de inatividade ou ao sair do aplicativo, cortina de privacidade para ocultar a tela no seletor de apps e **Modo Privacidade** para esconder valores em público.
* **Backups sob seu controle:**
  * **Backup local (`.lgp`):** exportação e restauração com opção de proteção por senha (**AES-256-GCM**).
  * **Google Drive pessoal:** sincronização opcional criptografada ponta a ponta antes do envio, armazenada exclusivamente na pasta privada da sua própria conta Google.

---

## Experiência como aplicativo (PWA)

Por ser um **Progressive Web App (PWA)**, o Ledgerly Pro pode ser instalado diretamente na tela inicial do Android, iOS ou computador sem precisar passar por lojas de aplicativos. Depois de instalado, ele abre em tela cheia, possui ícone próprio e se comporta como um aplicativo nativo leve e rápido.

---

## Resumo dos principais recursos

* Controle completo de carteira na B3 (Ações, Units, FIIs, FIAGROs, ETFs e BDRs, lote padrão e fracionário).
* Importação automatizada de notas de corretagem no padrão SINACOR (com extração de taxas, IRRF Ret. Fonte, CNPJ da corretora e conferência do líquido).
* Cálculo automático de preço médio, consolidação de posições e tela de evolução individual por ativo.
* Agenda diária de dividendos, JCP e rendimentos cruzada com a carteira, com cálculo automático de valor bruto e líquido.
* Painel de desempenho real consolidado, índice de saúde da carteira e análise de concentração por ativo e setor.
* Auditoria automática do banco de dados e conciliação com o extrato de posição da B3.
* Auxiliar completo de IRPF (Bens e Direitos prontos para copiar, Rendimentos por ficha e Apuração Mensal com DARF e abatimento de IRRF) com exportação offline em PDF e Excel.
* Funcionamento offline-first com bancos SQLite locais.
* Central de Segurança com PIN, biometria, criptografia AES-256-GCM em repouso, auto-bloqueio inteligente, backup local `.lgp` com senha e sincronização criptografada no Google Drive.