# Arquitetura atual da Clara

Este documento acompanha a arquitetura que está em uso. O [planejamento](../planejamento/planejamento-gestao-financeira.md) descreve a visão do produto e a evolução do modelo, incluindo etapas futuras.

## Componentes e dependências

```mermaid
flowchart LR
    Web["React · D3.js"] -->|HTTP /api| HTTP["Express"]
    HTTP --> App["Casos de uso"]
    App --> Ports["Portas definidas pela aplicação"]
    SQLite["Adaptador SQLite"] -. implementa .-> Ports
    Security["Adaptadores JWT e Argon2id"] -. implementam .-> Ports
    SQLite --> Data[("SQLite local")]
```

| Componente | Responsabilidade |
| --- | --- |
| [Interface web](../../web/src/) | Telas responsivas de cadastro, login, lançamento e resumo mensal. D3.js calcula as escalas dos gráficos a partir do resumo da API. |
| [Adaptador HTTP](../../server/http.ts) | Rotas Express, validação de dados e origem, leitura do cookie e tradução dos erros dos casos de uso em respostas HTTP. |
| [Aplicação](../../server/application.ts) | Coordena cadastro, sessão, registro de despesas e resumo mensal. Define as portas `Persistence`, `Passwords` e `AccessTokens`. |
| [Persistência](../../server/sqlite.ts) | Implementa a porta de persistência com SQLite e aplica [migrations SQL](../../server/migrations/) na inicialização. |
| [Segurança](../../server/security.ts) | Implementa hash Argon2id e emissão e verificação do JWT. |
| [Composição](../../server/main.ts) | Conecta os adaptadores aos casos de uso. O Vite encaminha `/api` no desenvolvimento e o Express serve o frontend compilado na execução local do build. |

Os [contratos compartilhados](../../shared/contracts.ts) descrevem os dados trocados pela interface e pela API. Instruções para execução e testes estão no [README](../../README.md).

## Fluxos e regras em vigor

- **Cadastro e sessão.** O cadastro cria o usuário e a Conta principal em uma transação de banco. O login emite um JWT de uma hora em cookie `HttpOnly`, com `SameSite=Lax` e `Secure` sob HTTPS. A API valida o token e consulta a sessão persistida. Sair revoga a sessão.
- **Registro de despesas.** A API determina o usuário pela sessão e resolve sua conta padrão. O catálogo é fixo e global. Apenas categorias de despesa aparecem no formulário. O banco protege o vínculo entre conta, usuário e categoria com chaves estrangeiras. A chave de reenvio é única por usuário, o que evita duplicar uma despesa quando a resposta original se perde.
- **Resumo mensal.** A persistência recupera as despesas do usuário no mês de `occurred_on`. O caso de uso calcula o total e os subtotais por categoria e por faixa de dias. Valores individuais usam centavos inteiros e os totais são enviados como strings para preservar a precisão. O mês inicial segue `America/Sao_Paulo`.

## Verificação

Os [testes unitários](../../tests/application.test.ts) exercitam os casos de uso com portas de teste e relógio fixo. A [integração da API](../../tests/clara.api.spec.ts) usa a fixture `request` do Playwright com Express e um SQLite temporário para verificar o contrato HTTP, a sessão, a persistência e o isolamento entre usuários. O [fluxo no navegador](../../tests/fluxo.spec.ts) usa a aplicação compilada para verificar cadastro, login, lançamento e resumo mensal em desktop e celular.

## Evolução e manutenção

PostgreSQL e categorias personalizadas constam do planejamento. A troca do banco envolve um novo adaptador, a migração de esquema e dados e a verificação dos mesmos contratos e regras de isolamento.

Atualize este documento quando uma mudança implementada afetar uma fronteira entre componentes, um contrato, um fluxo central, a persistência ou a autenticação. Registre alternativas e justificativas em decisões separadas quando houver histórico a preservar. Vincule o código relevante e mantenha as propostas no planejamento até que sejam implementadas.
