# Clara — Gestão financeira

Aplicação web para registrar entradas e despesas na **Conta principal**, criada no cadastro. O painel permite consultar dia, semana, mês e ano. O filtro por categoria afeta a lista e os gráficos e os cartões exibem os totais do período inteiro.

## Rodar localmente

Use Node.js 22.13 ou superior e npm.

```sh
npm ci
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Coloque a chave gerada em `JWT_SECRET` no arquivo `.env` e execute `npm run dev`. Acesse [localhost:5173](http://localhost:5173). O Vite encaminha `/api` ao Express na porta 3000. O Prisma Migrate prepara o banco SQLite na inicialização, em `data/clara.sqlite` por padrão, e adota automaticamente o histórico das versões anteriores.

Para executar o build local na mesma origem, use `npm run build` e `npm start`, depois acesse [localhost:3000](http://localhost:3000). Se definir `APP_ORIGIN`, use a origem exata pela qual o navegador acessa a aplicação.

## Conectar bancos pela Pluggy

No `.env` local, preencha `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET` e `PLUGGY_OWNER_USER_ID`. Você pode conferir o ID do usuário no campo `id` da rota [localhost:5173/api/auth/me](http://localhost:5173/api/auth/me) após fazer login. Reinicie o servidor após alterar o `.env`.

Na aba **Bancos**, use **Conectar banco** para abrir o widget ou **Importar conexão existente** para colar o Item ID de uma conexão já criada na aplicação Pluggy. O ID fica nos detalhes da conexão em **Applications → Demo → Connected Items**. Os vínculos salvos no SQLite são carregados ao abrir a Clara. [Guia do painel da Pluggy](https://docs.pluggy.ai/en/docs/guides/dashboard-connectors#3-find-the-itemid)

Execute `npm run pluggy:check` para consultar no terminal as contas e investimentos dos Items ativos já cadastrados para o proprietário.

A aba **Bancos** abre o Pluggy Connect para os conectores brasileiros de Open Finance habilitados na sua aplicação. Em desenvolvimento, defina `PLUGGY_INCLUDE_SANDBOX=true` para usar o [sandbox da Pluggy](https://docs.pluggy.ai/en/docs/guides/sandbox). Dados de teste são identificados como sandbox nas telas.

Para o retorno OAuth, configure `APP_ORIGIN` com a origem HTTPS pública da Clara e permita essa origem no painel da Pluggy. Para recuperar conexões quando a aba do widget fecha, configure no painel os eventos `item/created`, `item/updated`, `item/error` e `item/deleted` para a rota HTTPS `/api/open-finance/webhook` e coloque o segredo de assinatura em `PLUGGY_WEBHOOK_SECRET`. [Retorno OAuth](https://docs.pluggy.ai/en/docs/connect-widget/oauth-support) · [Webhooks](https://docs.pluggy.ai/en/reference/webhooks)

## Prisma

O arquivo definido em `DATABASE_PATH` é usado tanto pelo servidor quanto pelo CLI do Prisma. O [schema](prisma/schema.prisma) mapeia o banco e o [histórico de migrations](prisma/migrations/) controla sua evolução.

- `npm run db:generate` regenera o cliente TypeScript, também gerado em `npm ci`.
- `npm run db:migrate` aplica as migrations pendentes, incluindo a adoção de um banco legado.
- `npm run db:studio` executa as migrations e abre o Prisma Studio para inspecionar o banco.

Para desenvolver migrations, use um banco de teste e gere o SQL com `npx prisma migrate dev --create-only --name nome_da_mudanca`. Revise as restrições `CHECK`, as opções `STRICT` e as chaves estrangeiras em eventuais reconstruções de tabelas antes de aplicar a migration.

## Verificar

- `npm test` executa os testes unitários dos casos de uso, da formatação de valores e do calendário.
- Após `npm run build` e `npx playwright install chromium`, `npm run test:e2e` executa os testes de integração da API e o fluxo completo em desktop e numa viewport móvel.

## Estrutura

O frontend usa React, Vite e D3.js. Em `server/`, os casos de uso declaram as interfaces consumidas pelos adaptadores HTTP, Prisma com SQLite e autenticação. Os valores são armazenados em centavos com `BigInt` na camada Prisma. A API recebe valores individuais como inteiros e fornece os agregados em centavos como strings decimais, preservando a precisão das somas.

O planejamento registra a visão mais ampla do projeto. A Clara usa SQLite local, categorias fixas e lançamentos manuais. [Arquitetura atual](Decisões%20de%20Projeto/arquitetura/arquitetura-atual.md) · [Planejamento](Decisões%20de%20Projeto/planejamento/planejamento-gestao-financeira.md) · [Design no Figma](https://www.figma.com/design/fJXjJayOqco0tucWoqVQ3j/Clara)
