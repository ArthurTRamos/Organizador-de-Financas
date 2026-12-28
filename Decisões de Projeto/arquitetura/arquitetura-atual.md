# Arquitetura atual da Clara

Este documento acompanha a arquitetura que está em uso. O [planejamento](../planejamento/planejamento-gestao-financeira.md) descreve a visão do produto e a evolução do modelo, incluindo etapas futuras.

## Componentes e dependências

```mermaid
flowchart LR
    Web["React · D3.js"] -->|HTTP /api| HTTP["Express"]
    HTTP --> App["Casos de uso"]
    App --> Ports["Portas definidas pela aplicação"]
    SQLite["Adaptador Prisma Client"] -. implementa .-> Ports
    Security["Adaptadores JWT e Argon2id"] -. implementam .-> Ports
    SQLite --> Data[("SQLite local")]
    Migrate["Prisma Migrate"] --> Data
```

| Componente | Responsabilidade |
| --- | --- |
| [Interface web](../../web/src/) | Telas responsivas de cadastro, login, lançamento e painel por período. D3.js calcula as escalas dos gráficos a partir do resumo da API. |
| [Adaptador HTTP](../../server/http.ts) | Rotas Express, validação de dados e origem, leitura do cookie e tradução dos erros dos casos de uso em respostas HTTP. |
| [Aplicação](../../server/application.ts) | Coordena cadastro, sessão, registro de entradas e despesas e resumo por período. Define as portas `Persistence`, `Passwords` e `AccessTokens`. |
| [Persistência](../../server/sqlite.ts) | Implementa a porta assíncrona de persistência usando Prisma Client e o adaptador better-sqlite3. |
| [Schema e migrations](../../prisma/schema.prisma) | Define os modelos Prisma. O [Prisma Migrate](../../prisma/migrations/) evolui o SQLite durante a inicialização. |
| [Segurança](../../server/security.ts) | Implementa hash Argon2id e emissão e verificação do JWT. |
| [Composição](../../server/main.ts) | Conecta os adaptadores aos casos de uso. O Vite encaminha `/api` no desenvolvimento e o Express serve o frontend compilado na execução local do build. |

Os [contratos compartilhados](../../shared/contracts.ts) descrevem os dados trocados pela interface e pela API. Instruções para execução e testes estão no [README](../../README.md).

## Fluxos e regras em vigor

- **Cadastro e sessão.** O cadastro cria o usuário e a Conta principal em uma transação de banco. O login emite um JWT de uma hora em cookie `HttpOnly`, com `SameSite=Lax` e `Secure` sob HTTPS. A API valida o token e consulta a sessão persistida. Sair revoga a sessão.
- **Registro manual.** A API determina o usuário pela sessão e resolve sua conta padrão. O catálogo é fixo e global, com categorias próprias para cada tipo. A segunda migration adiciona Pix recebido, Aposentadoria, Férias e Outros de entrada ao Salário já existente. As chaves estrangeiras protegem os vínculos entre conta, usuário, categoria e tipo. O reenvio idêntico com a mesma chave devolve o lançamento original.
- **Resumo por período.** A interface e a aplicação usam o [mesmo calendário](../../shared/periods.ts), com mês inicial em `America/Sao_Paulo` e semanas de segunda a domingo. O SQLite consulta os lançamentos do usuário entre os limites inclusivos de `occurred_on`. A aplicação calcula os totais de entradas e despesas do período inteiro e aplica o filtro de categoria apenas à lista e aos agrupamentos dos gráficos. As somas em centavos são transmitidas como strings.

No painel, o rótulo do período abre a seleção direta. O calendário seleciona um dia ou uma data dentro da semana, o seletor mensal oferece os doze meses e os modos mensal e anual aceitam o ano digitado.

## Persistência e histórico de migrations

O Prisma 7.10.1 mapeia as tabelas existentes por meio do schema em `prisma/`. A porta `Persistence` é assíncrona. Os casos de uso aguardam as gravações e as consultas e o adaptador traduz os modelos Prisma para os contratos da aplicação. As transações usam `BigInt` para valores em centavos e as sessões usam `BigInt` para segundos Unix.

Na inicialização, a [rotina de migração](../../server/migrate.ts) verifica o antigo histórico `schema_migrations`, registra as versões conhecidas no Prisma Migrate e aplica as migrations pendentes. O histórico ativo fica em `_prisma_migrations`. A terceira migration alinha os índices e os tipos físicos ao schema Prisma. Nas duas tabelas que usam `BIGINT`, ela preserva a integridade de tipos por `CHECK` explícito, equivalente às restrições das tabelas SQLite `STRICT`, além da faixa de valores e das referências compostas existentes.

Use `DATABASE_PATH` para selecionar o arquivo SQLite. Ao evoluir o schema, revise o SQL gerado para manter as restrições específicas do banco, que incluem a unicidade da conta principal por usuário e a compatibilidade entre tipo e categoria.

## Contratos de lançamentos e painel

- `POST /api/transactions` aceita `movementType=income` ou `expense` no corpo JSON e usa `expense` se o campo estiver ausente. `GET /api/categories?movementType=all` fornece o catálogo com tipo. O parâmetro também aceita `income` ou `expense`. A consulta sem parâmetro retorna o catálogo de despesas original.
- `GET /api/dashboard?period=week&date=2027-01-01` retorna o intervalo, os totais completos, os grupos de tempo e categoria e a lista de lançamentos. `period` aceita `day`, `week`, `month` ou `year`. `categoryId` restringe a lista e os gráficos. A chamada sem parâmetros novos e o parâmetro `month` preservam o resumo mensal de despesas anterior.

## Verificação

Os [testes unitários](../../tests/application.test.ts) exercitam os casos de uso com portas de teste e relógio fixo. A [integração da API](../../tests/clara.api.spec.ts) verifica sessão, persistência, migração, filtro e isolamento entre usuários com Playwright, Express e SQLite temporário. O [fluxo no navegador](../../tests/fluxo.spec.ts) usa a aplicação compilada para verificar acesso, lançamento, filtro e navegação entre períodos em desktop e celular.

## Evolução e manutenção

PostgreSQL e categorias personalizadas constam do planejamento. A troca do banco envolve um novo adaptador, a migração de esquema e dados e a verificação dos mesmos contratos e regras de isolamento.

Atualize este documento quando uma mudança implementada afetar uma fronteira entre componentes, um contrato, um fluxo central, a persistência ou a autenticação. Registre alternativas e justificativas em decisões separadas quando houver histórico a preservar. Vincule o código relevante e mantenha as propostas no planejamento até que sejam implementadas.
