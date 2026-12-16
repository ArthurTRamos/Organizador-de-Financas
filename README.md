# Clara — Gestão financeira

MVP web para registrar despesas e consultar o total mensal. O cadastro cria uma **Conta principal** automaticamente. O painel mostra os lançamentos e os gráficos de despesas por faixa de dias e por categoria.

## Rodar localmente

Use Node.js 22.13 ou superior e npm.

```sh
npm ci
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Coloque a chave gerada em `JWT_SECRET` no arquivo `.env` e execute `npm run dev`. Acesse [localhost:5173](http://localhost:5173). O Vite encaminha `/api` ao Express na porta 3000. O banco SQLite é criado em `data/clara.sqlite`, com as migrations aplicadas na inicialização.

Para executar o build local na mesma origem, use `npm run build` e `npm start`, depois acesse [localhost:3000](http://localhost:3000). Se definir `APP_ORIGIN`, use a origem exata pela qual o navegador acessa a aplicação.

## Verificar

- `npm test` executa os testes unitários dos casos de uso, da formatação de valores e do calendário.
- Após `npm run build` e `npx playwright install chromium`, `npm run test:e2e` executa os testes de integração da API e o fluxo completo em desktop e numa viewport móvel.

## Estrutura

O frontend usa React, Vite e D3.js. Em `server/`, os casos de uso declaram as interfaces consumidas pelos adaptadores HTTP, SQLite e de autenticação. Os valores são armazenados em centavos. A API recebe valores individuais como inteiros e fornece os agregados em centavos como strings decimais, preservando a precisão das somas.

O planejamento registra a visão mais ampla do projeto. Este MVP usa SQLite local, categorias fixas e lançamentos manuais de despesa. [Arquitetura atual](Decisões%20de%20Projeto/arquitetura/arquitetura-atual.md) · [Planejamento](Decisões%20de%20Projeto/planejamento/planejamento-gestao-financeira.md) · [Design no Figma](https://www.figma.com/design/fJXjJayOqco0tucWoqVQ3j/Clara)
