# Estudando a Clara pelo código

Comece registrando uma despesa fictícia de **R$ 42,25 na padaria**. Antes de salvar, tente prever três coisas. Qual valor vai sair do navegador? Como a API sabe a quem pertence a despesa? Qual número vai mudar no painel? Acompanhar essas três respostas dá um caminho para aprender React, HTTP e banco de dados dentro da mesma tarefa.

Este guia acompanha a revisão `6e37421`. Nela, a Clara já registra entradas, despesas, aportes, resgates e valores de investimentos por data. Também há integração com a Pluggy para o proprietário configurado, com leitura de contas, investimentos e movimentações de cartão. O planejamento original ajuda a entender a intenção do produto, mas alguns itens descritos ali como futuros já têm implementação e testes. [Planejamento do produto](planejamento-gestao-financeira.md) · [Montagem do servidor](../../server/main.ts) · [Rotas da API](../../server/http.ts)

## 1. Acompanhe uma despesa da tela ao banco e de volta

Use uma conta de teste e dados fictícios. O README explica como preparar o ambiente e iniciar a aplicação com `npm run dev`. Para este exercício, basta usar o lançamento manual. No navegador, abra as ferramentas de desenvolvedor, selecione a aba **Rede** e registre a despesa na categoria Alimentação. Procure as duas requisições abaixo. [Execução local](../../README.md)

| Etapa | O que observar | Onde ler |
| --- | --- | --- |
| Digitar | O formulário recebe o texto `42,25`. A função `readMoney` o converte para o inteiro `4225`. O formulário informa tipo, data e categoria. | [Formulário](../../web/src/TransactionDialog.tsx) · [Conversão de valores](../../web/src/format.ts) |
| Enviar | `POST /api/transactions` pede a criação do lançamento. No corpo JSON aparece `amountCents: 4225`. O navegador envia o cookie da sessão. | [Cliente HTTP da interface](../../web/src/api.ts) |
| Validar | O Express encaminha a requisição. O Zod confere o formato, incluindo valor inteiro positivo e data válida. O caso de uso `createTransaction` verifica se a categoria é de despesa e busca a conta principal do usuário identificado pela sessão. | [Validação HTTP](../../server/http.ts) · [Caso de uso](../../server/application.ts) |
| Gravar | `saveTransaction` usa o Prisma para gravar a linha no SQLite. A resposta HTTP tem status `201` e inclui o identificador do lançamento. Guarde esse ID para o passo seguinte. | [Adaptador SQLite](../../server/sqlite.ts) · [Modelo Transaction](../../prisma/schema.prisma) |
| Conferir | Após salvar, o painel consulta `GET /api/dashboard` com período e data. Ache o mesmo ID em `transactions`. Em um período que continha apenas essa despesa, `totals.expenseCents` será a string `"4225"`, e a tela mostrará R$ 42,25. | [Painel](../../web/src/DashboardScreen.tsx) · [Formato da resposta](../../shared/contracts.ts) |

**Use esse caminho para investigar um erro.** Se você digitar R$ 42,25 e a tela mostrar R$ 4.225,00, compare o corpo do POST, a resposta do GET e o texto exibido. Encontrar o primeiro ponto em que o valor muda ajuda a decidir se deve abrir o formulário, o servidor ou a função de exibição.

## 2. Entenda o que os números representam

### Despesa, caixa e patrimônio respondem a perguntas diferentes

Faça estas previsões para um período inicialmente vazio. Use dados manuais nos dois primeiros cenários. Para o terceiro, o teste de integração fornece uma compra fictícia e dispensa conectar um banco real.

| Cenário | Resultado esperado | Regra que explica o resultado |
| --- | --- | --- |
| Registrar R$ 100 de entrada e R$ 42,25 de despesa manual | Entradas de R$ 100, despesas de R$ 42,25 e variação de caixa de **+R$ 57,75**. Ao filtrar por Alimentação, a lista mostra a despesa e o cartão de entradas continua em R$ 100. | O resumo soma todo o período antes de aplicar o filtro à lista e aos gráficos. |
| Acrescentar um aporte de R$ 20 ao cenário anterior | O painel continua com R$ 42,25 de despesas. Os aportes somam R$ 20 e a variação de caixa passa a **+R$ 37,75**. | O aporte movimenta dinheiro da conta para uma aplicação. O resgate faz o caminho inverso. |
| Em outro período vazio, vincular uma despesa manual de R$ 42,25 à compra correspondente do cartão | Depois do vínculo, há **uma** despesa de R$ 42,25. A variação de caixa passa de −R$ 42,25 a **R$ 0,00**. | A conciliação identifica os dois registros como a mesma compra. A Clara reconhece a origem cartão e exclui essa compra do cálculo de caixa. O pagamento da fatura tem tratamento próprio na leitura e não é elegível para confirmação como compra. |

Leia `summarizePeriod` e `cashMovementTotals` lado a lado. A primeira função calcula as despesas exibidas. A segunda seleciona quais lançamentos entram na variação de caixa. Para conferir o terceiro cenário, procure `manuallyEntered` no teste e acompanhe o ID até a confirmação. [Cálculos do painel](../../server/application.ts) · [Cálculos de caixa](../../server/investments.ts) · [Teste de conciliação](../../tests/open-finance.api.spec.ts)

**E quanto rendeu o investimento?** Imagine dois fechamentos de uma aplicação, R$ 1.000 no primeiro e R$ 1.210 no segundo, com um aporte de R$ 200 entre eles. O rendimento calculado é **R$ 10**. A função `reportedReturnFor` usa os dois fechamentos mais recentes, desconta os aportes e soma os resgates entre as datas. Um movimento no dia do primeiro fechamento fica fora do intervalo e um no dia do último entra. Com apenas um fechamento, a função devolve `null`. Mostrar “sem dados suficientes” comunica algo diferente de mostrar rendimento zero. [Regra de rendimento](../../server/investments.ts) · [Exemplo executável](../../tests/investments.test.ts)

## 3. Conceitos que você já pode praticar

| Conceito | O que significa na Clara | Experimento curto |
| --- | --- | --- |
| Contrato de API e validação | `NewTransaction` descreve para o TypeScript quais campos o código espera. O Zod confere os dados que de fato chegaram pela rede, onde um cliente pode enviar um valor fora desse formato. | Compare o tipo com `transactionBody`. Para `amountCents: 42.25` e para uma despesa com categoria Salário, identifique em qual camada cada pedido seria rejeitado. [Contrato](../../shared/contracts.ts) · [Validação](../../server/http.ts) · [Regra de categoria](../../server/application.ts) |
| Dinheiro e precisão | A Clara guarda valores em centavos. Usa `BigInt`, um inteiro que representa somas grandes com exatidão, e envia os totais como texto no JSON. O D3 converte números em posições e alturas de barras. A tabela do gráfico usa os valores exatos enviados pela API. | Siga `0,01` da entrada à exibição. Depois encontre o teste que formata um total maior do que um `number` consegue representar com precisão inteira. [Teste monetário](../../tests/format.test.ts) · [Gráfico e tabela](../../web/src/DashboardCharts.tsx) |
| Data civil e intervalo | A data de uma compra representa um dia do calendário. Para definir o dia atual, a aplicação usa o horário de São Paulo. A semana começa na segunda e pode atravessar dois anos. | Antes de abrir o teste, escreva o primeiro e o último dia da semana que contém 01/01/2027. O resultado esperado vai de 28/12/2026 a 03/01/2027. [Calendário compartilhado](../../shared/periods.ts) · [Casos de borda](../../tests/format.test.ts) |
| Portas e adaptadores | Uma porta descreve operações de que a aplicação precisa, como buscar a conta principal. Um adaptador executa essas operações com uma tecnologia concreta. `createApplication` recebe essas dependências como argumentos. | Abra `applicationFor` e veja como um teste fornece sua própria resposta para `findCategory`. Assim dá para testar a regra de categoria sem subir o SQLite. [Caso de uso](../../server/application.ts) · [Teste com dependências substituídas](../../tests/application.test.ts) |
| Autenticação e autorização | O login identifica a pessoa. O cookie leva um token assinado (JWT) e a API consulta a sessão persistida. Para acessar um recurso, importa também quem é o dono. Ao buscar movimentos de um período, o banco recebe o ID do usuário e as datas. | Siga o ID desde `requireAuth` até a condição `where` de `periodTransactions`. Localize também o teste em que uma sessão revogada perde acesso. [HTTP](../../server/http.ts) · [Consulta](../../server/sqlite.ts) · [Teste de sessão](../../tests/application.test.ts) |
| Idempotência | Repetir a mesma tentativa deve ter um único efeito. Se a conexão cair depois de o banco salvar a despesa, repetir o envio no mesmo formulário reutiliza a chave `Idempotency-Key` enquanto os dados forem idênticos. A combinação de usuário e chave é única no banco. | Compare duas situações. Reenviar uma tentativa recupera o mesmo ID. Cadastrar outra compra legítima de mesmo valor, com uma nova chave, permite outro registro. Confira também o conflito ao reutilizar a chave com dados diferentes. [Formulário](../../web/src/TransactionDialog.tsx) · [Restrição de unicidade](../../prisma/schema.prisma) · [Teste de reenvio](../../tests/application.test.ts) |
| Estado e efeitos no React | O período selecionado é estado da tela. Uma mudança dispara uma consulta. O painel usa `AbortController` para cancelar a consulta anterior quando o usuário troca de período rapidamente. | Com a rede lenta nas ferramentas do navegador, alterne entre dois meses e confira se a lista final corresponde ao último mês selecionado. [Efeito de consulta do painel](../../web/src/DashboardScreen.tsx) |
| Integração externa e cache | A Pluggy fornece dados conectados. A Clara guarda leituras temporariamente em memória. Se a atualização falhar e houver uma leitura anterior disponível, a API pode devolvê-la com `stale: true`, indicando que os dados estão desatualizados. | Siga a chamada `finance.fail()` no teste. Descubra por que ainda é possível mostrar a última posição conhecida e por que confirmar uma compra exige consultar seus dados novamente. [Leitura e confirmação](../../server/open-finance.ts) · [Provedor simulado](../../tests/open-finance-fixture.ts) · [Teste de indisponibilidade](../../tests/open-finance.api.spec.ts) |

## 4. Próximos passos em ordem de aprendizado

### Primeiro exercício — escrever um teste pequeno de rendimento

**Pergunta de produto.** Se uma aplicação valia R$ 1.000, a pessoa resgatou R$ 100 e o novo fechamento é de R$ 910, quanto ela ganhou? O rendimento foi **R$ 10**. Esse exemplo exercita o sinal do resgate. O teste atual de rendimento já ilustra o lado dos aportes.

Acrescente um cenário em `tests/investments.test.ts` com as duas avaliações em ordem decrescente de data e um resgate entre elas. Espere `amountCents` igual a `"1000"`. Rode `node --import tsx --test tests/investments.test.ts`. O exercício está concluído quando o teste passa e você consegue explicar por que o saldo final caiu mesmo com rendimento positivo. [Teste de partida](../../tests/investments.test.ts) · [Função exercitada](../../server/investments.ts)

### Primeira melhoria de interface — buscar na lista por descrição

**Problema.** Hoje o painel permite filtrar por categoria. Uma pessoa que se lembra de ter escrito “padaria” ainda precisa percorrer a lista para encontrar a compra. Como o painel já recebe os lançamentos do período, dá para experimentar a busca na própria tela.

Acrescente um campo com rótulo junto à lista. Guarde o texto com `useState` e derive as linhas visíveis a partir de `dashboard.transactions`. Combine busca e categoria, trate descrições ausentes e mostre uma mensagem quando nenhum item corresponder. Dê à busca um escopo claro no rótulo, por exemplo “Buscar na lista por descrição”.

**Como conferir.** Cadastre “Padaria da praça” e “Mercado”. Digitar “PADARIA” deve exibir apenas a primeira compra. Limpar o campo deve recuperar as duas. Totais e gráficos devem manter os valores anteriores à busca. Esses critérios cabem em um teste de navegador semelhante ao fluxo já existente. [Lista atual](../../web/src/DashboardScreen.tsx) · [Teste de navegador](../../tests/fluxo.spec.ts)

### Depois — investigar o custo do painel anual

**Observação do código.** O adaptador traz os lançamentos do intervalo, ordenados por data e ID. A aplicação percorre essa coleção para montar totais, gráficos e lista. Assim, um ano com mais lançamentos pode aumentar tanto o trabalho do servidor quanto o tamanho do JSON. A leitura do código sugere onde medir. O tempo real depende do volume de dados.

Em um banco descartável, compare a mesma consulta anual com 100 e 10.000 lançamentos fictícios. Anote a duração e o tamanho da resposta na aba Rede. Se a lista concentrar o custo, experimente paginação, entregando um grupo de linhas por vez. Use a ordenação por data e ID para que compras do mesmo dia tenham uma posição definida. Para aceitar a mudança, confira que virar a página preserva os totais e gráficos do período inteiro e que cada lançamento aparece uma vez. [Consulta ordenada](../../server/sqlite.ts) · [Resumo](../../server/application.ts) · [Índice por usuário e data](../../prisma/schema.prisma)

## 5. Ideias para quando quiser ampliar o produto

| Ideia | Conceito a estudar | Primeiro recorte e critério de conclusão |
| --- | --- | --- |
| Categorias pessoais | **Modelagem relacional e migrations.** Uma migration é uma mudança versionada no banco. Hoje o catálogo é global. Categorias pessoais exigem decidir como elas convivem com as categorias que já aparecem no histórico. | Desenhe a relação entre usuário, categoria e lançamento. Simule a atualização de um banco antigo. Os lançamentos antigos devem abrir, e uma categoria criada por Ana deve ficar disponível apenas para Ana. [Schema](../../prisma/schema.prisma) · [Histórico de migrations](../../prisma/migrations/) |
| Importação de extrato CSV | **Validação por linha e conciliação.** Uma compra pode chegar pelo arquivo depois de ter sido digitada manualmente. Valor e data semelhantes servem para sugerir uma correspondência e pedir confirmação. | Comece com uma prévia de três linhas fictícias, uma válida, uma com data inválida e uma possível duplicata. A prévia deve explicar o destino de cada linha antes de gravar. O fluxo atual de revisão de compras oferece um exemplo. [Conciliação de cartão](../../server/open-finance.ts) |
| Comparação de gastos entre meses | **Agregação.** Agrupar é reunir lançamentos com a mesma categoria e calcular um total para cada grupo. Essa consulta também pode servir de base para o assistente previsto no planejamento. | Compare dois meses fictícios e mostre “Alimentação passou de R$ 80 para R$ 100, aumento de R$ 20”. Defina o que exibir se o primeiro mês tiver total zero. Se depois houver uma explicação por IA, os números já poderão ser conferidos na API. [Agrupamento atual](../../server/application.ts) · [Visão do produto](planejamento-gestao-financeira.md) |
| Avaliar PostgreSQL | **Portabilidade de persistência.** O schema e as migrations em uso são de SQLite. Além de abrir uma conexão com outro banco, seria preciso transportar dados e reproduzir as regras de unicidade e relacionamento. | Quando houver necessidade concreta de outro banco, faça uma prova de conceito com dados fictícios. Cadastre um usuário, reenvie um lançamento e compare IDs e totais entre os dois bancos. Use os testes de API como especificação do comportamento. [Inicialização e migração](../../server/migrate.ts) · [Testes de persistência](../../tests/clara.api.spec.ts) |

## Como escolher a verificação de cada mudança

| Se você mudou… | Comece por… | O que isso verifica |
| --- | --- | --- |
| Um tipo ou contrato compartilhado | `npm run typecheck` | Se os trechos escritos em TypeScript continuam usando campos e tipos compatíveis. |
| Uma regra de cálculo, data ou reenvio | `npm test` | Se os exemplos das suítes unitárias continuam retornando os valores esperados. |
| Uma rota, consulta ou migration | `npm run build` e `npm run test:e2e -- --project=api` | Se HTTP, casos de uso e persistência funcionam juntos nos cenários da API. |
| Uma interação na tela | Após o build e a instalação do Chromium indicada no README, `npm run test:e2e -- --project=desktop --project=celular` | Se o fluxo pode ser concluído no navegador nas duas dimensões de tela configuradas. |

Na análise desta revisão, passaram a verificação de tipos e as suítes unitárias. Os cenários de integração e navegador citados foram consultados no código. [Comandos do projeto](../../package.json) · [Configuração do Playwright](../../playwright.config.ts) · [Preparo do ambiente](../../README.md)
