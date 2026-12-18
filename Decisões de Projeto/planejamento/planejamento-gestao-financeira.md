# Planejamento do app de gestão financeira

## Objetivo e escopo

Aplicação web responsiva para pessoas físicas registrarem receitas, despesas e investimentos e acompanharem um resumo por dia, semana, mês e ano. Cada usuário tem acesso aos próprios dados. A sincronização automática via Open Finance e o assistente financeiro são evoluções planejadas.

O primeiro fluxo entregue permite **criar uma conta de usuário, entrar, cadastrar uma despesa e conferir o total do mês**. A segunda etapa acrescenta entradas manuais, filtro por categoria e navegação por período. Investimentos fazem parte da evolução planejada.

## Stack e arquitetura

| Parte | Decisão |
| --- | --- |
| Interface | React, com layout responsivo para desktop e celular. |
| API | Node.js com Express. |
| Arquitetura | Hexagonal. A aplicação define os casos de uso e as interfaces de que precisa. HTTP, persistência e integração bancária ficam nos adaptadores. |
| Banco | PostgreSQL. O esquema tem relações entre usuários, contas, categorias e lançamentos. Chaves estrangeiras e unicidade ajudam a garantir a integridade, e SQL atende aos filtros e às somas por período. |

O React chama a API do Express. O adaptador HTTP obtém o usuário autenticado e chama o caso de uso, como `RegistrarDespesa` ou `ConsultarResumo`. O adaptador PostgreSQL persiste os movimentos e executa as agregações. A futura importação pode reaproveitar as regras de registro e classificação.

## Modelo inicial de dados

### `users`

| Campo | Tipo e restrição |
| --- | --- |
| `id` | `UUID PRIMARY KEY`, gerado pelo sistema. |
| `name` | `TEXT NOT NULL`. |
| `email` | `TEXT NOT NULL UNIQUE`. Aplicar a mesma normalização no cadastro e no login. |
| `password_hash` | `TEXT NOT NULL`. Usar Argon2id com salt gerado pela biblioteca, se a aplicação gerenciar senhas. |

O MVP pede nome, e-mail e senha. Reavaliar a necessidade de CPF quando o fluxo do provedor de Open Finance estiver definido.

### `accounts`

| Campo | Tipo e restrição |
| --- | --- |
| `id` | `UUID PRIMARY KEY`, gerado pelo sistema para contas manuais e importadas. |
| `user_id` | `UUID NOT NULL`, FK para `users.id`. |
| `name` | `TEXT NOT NULL`. Exemplo **Inter • Conta corrente**. |
| `institution_name` | `TEXT` opcional. Exemplo **Banco Inter**. |

Declarar `UNIQUE (user_id, id)` para permitir a referência composta a partir dos lançamentos. Vincular a identificação do provedor à conta local quando a integração for implementada. Assim, uma conta inicialmente manual pode manter seu histórico quando for conectada ao banco.

### `categories`

| Campo | Tipo e restrição |
| --- | --- |
| `id` | `UUID PRIMARY KEY`. |
| `user_id` | `UUID NOT NULL`, FK para `users.id`. |
| `name` | `TEXT NOT NULL`. Exemplos **Salário** e **Alimentação**. |
| `kind` | `TEXT NOT NULL` com `CHECK` para `income` e `expense`. |

Declarar `UNIQUE (user_id, id)`. A categoria pertence ao usuário e pode ser usada em qualquer conta dele. O caso de uso valida a compatibilidade entre o tipo da categoria e o movimento. Oferecer categorias iniciais no cadastro é uma opção de interface.

### `transactions`

| Campo | Tipo e restrição |
| --- | --- |
| `id` | `UUID PRIMARY KEY`. Distingue movimentos legítimos com os mesmos dados. |
| `user_id` | `UUID NOT NULL`, obtido da identidade autenticada. |
| `account_id` | `UUID NOT NULL`. Conta do movimento. |
| `category_id` | `UUID` opcional no banco. No cadastro manual, o caso de uso exige categoria. A futura importação pode deixar a classificação pendente. |
| `movement_type` | `TEXT NOT NULL` com `CHECK`. Começar com `income` e `expense`. |
| `amount` | `NUMERIC(14,2) NOT NULL` com `CHECK (amount > 0)`. A proposta assume valores em reais, com o sentido do movimento definido pelo tipo. |
| `occurred_on` | `DATE NOT NULL`. Data usada nos relatórios. |
| `description` | `TEXT` opcional. |

O PostgreSQL deve garantir que a conta e a categoria vinculadas a um movimento tenham o mesmo proprietário:

```sql
FOREIGN KEY (user_id, account_id) REFERENCES accounts (user_id, id),
FOREIGN KEY (user_id, category_id) REFERENCES categories (user_id, id)
```

As FKs protegem os vínculos. A API deve usar a identidade autenticada para restringir criações, leituras, alterações, exclusões e resumos. Um ID enviado pela interface serve para localizar um recurso dentro desse escopo.

## Regras do fechamento

| Exemplo fictício | Efeito no resumo |
| --- | --- |
| Receber R$ 2.500 de salário | R$ 2.500 em receitas, na categoria Salário. |
| Comprar R$ 120 no supermercado com cartão | R$ 120 em despesas, na categoria Alimentação. |
| Pagar a fatura que contém a compra já registrada | A compra continua contando uma única vez. A conciliação entra quando houver suporte a faturas. |
| Fazer Pix de R$ 300 entre contas próprias | Movimenta o saldo das duas contas. Receitas e despesas ficam iguais. |
| Aportar R$ 200 em um CDB | R$ 200 em aportes e saída de caixa da conta de origem. |
| Resgatar R$ 100 de uma aplicação | R$ 100 em resgates e entrada de caixa na conta de destino. |

No mês de exemplo, considerando salário, supermercado e aporte, o painel mostra **R$ 2.500 em receitas, R$ 120 em despesas e R$ 200 em aportes**. Se a compra já tiver sido liquidada e os três fluxos passarem pela mesma conta no mês, a variação do caixa dessa conta é de **R$ 2.180**.

Os resumos diário, semanal, mensal e anual são calculados sobre os movimentos usando `occurred_on`. A semana vai de segunda a domingo. O filtro por categoria vale para a lista e os gráficos, e os cartões mostram os totais completos de entradas e despesas. A regra para atribuir compras de cartão a um período deve ser explicitada quando o suporte a faturas for introduzido.

## Investimentos

Adicionar `investments` para identificar cada aplicação do usuário, com nome, instituição e tipo, como CDB, LCI ou Tesouro Selic. Vincular a aplicação aos movimentos correspondentes quando forem introduzidos `investment_contribution` e `investment_redemption`. **CDB é o tipo do investimento. Aporte é o tipo do movimento.** Duas aplicações do mesmo tipo podem coexistir e cada uma pode ter vários movimentos.

Para acompanhar patrimônio e rendimento, adicionar `investment_valuations` para registrar quanto cada aplicação valia em uma data. No exemplo de um CDB que começa o mês com R$ 1.000, recebe um único aporte de R$ 200 e termina com R$ 1.210, a variação de R$ 210 se divide em **R$ 200 de aporte e R$ 10 de rendimento**.

## Ordem de implementação

1. **Lançamento manual.** Validar o fechamento de exemplo no papel. Criar o esquema inicial e entregar cadastro, login, registro de despesa e resumo mensal.
2. **Receitas e períodos.** Entregue com registro manual de Salário, Pix recebido de terceiros, Aposentadoria, Férias e Outros. O painel mostra um período por vez e filtra a lista e os gráficos por uma categoria.
3. **Investimentos.** Cadastrar aplicações, registrar aportes e resgates e incluir posições por data para exibir evolução patrimonial.
4. **Importação.** Usar CSV como opção intermediária. Testar Open Finance em sandbox e confirmar cobertura, condições de acesso, escopo dos identificadores e comportamento em reconexões antes da sincronização real. Gravar identificadores externos com unicidade no escopo documentado. Tratar a conciliação com lançamentos manuais como uma regra própria.
5. **Assistente financeiro.** Começar com ferramentas de leitura, como comparar despesas por categoria ou resumir aportes e rendimentos. A API calcula os valores e aplica a autorização. A LLM explica os resultados e a interface permite conferir os lançamentos. Avaliar modelo local e API de LLM com dados fictícios. Considerar MCP quando houver interesse em expor as mesmas consultas a outros clientes de IA.

## Critérios de aceitação

- Duas contas do mesmo usuário podem usar a mesma categoria.
- Um lançamento que aponta para uma conta ou categoria de outro usuário é rejeitado.
- Uma despesa recebe uma categoria compatível, como Alimentação, e a aplicação rejeita Salário para esse movimento.
- Listagens e resumos retornam apenas dados do usuário autenticado. Operações de alteração e exclusão respeitam o mesmo escopo.
- O resumo reproduz os totais do fechamento fictício para os movimentos já implementados.
- Na etapa de importação, sincronizar duas vezes a mesma transação com o mesmo ID externo preserva um único registro.

## Em aberto

- Definir ORM ou ferramenta de migrations e o mecanismo de sessão.
- Detalhar a modelagem de transferências entre contas próprias e do ciclo de compras e pagamentos de cartão.
- Escolher provedor de Open Finance e validar produtos cobertos, reconexões e identificadores externos.
- Escolher o modelo de IA e avaliar se o assistente terá clientes externos via MCP.

## Referências técnicas

- [PostgreSQL — restrições e chaves estrangeiras](https://www.postgresql.org/docs/current/ddl-constraints.html)
- [PostgreSQL — tipos numéricos](https://www.postgresql.org/docs/current/datatype-numeric.html)
- [OWASP — armazenamento de senhas](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [Banco Central — instituições participantes do Open Finance](https://www.bcb.gov.br/meubc/faqs/p/os-bancos-e-instituicoes-que-participam-do-open-finance)
- [Pluggy — listagem de contas por conexão](https://docs.pluggy.ai/pt/reference/account/accounts-list)
