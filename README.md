# Catraca

Venda de ingressos para eventos pequenos (shows em bar, workshops, meetups), construída em modo agente
com Spec-Driven Development: PRD → spec/plano/contrato por feature → implementação por agentes em waves
(uma delas em paralelo) → avaliação por agente independente → fluxo do avaliador na main.

## Como rodar

**Pré-requisitos:** Linux ou macOS (no Windows, WSL ou Git Bash), Docker com Compose v2, Git, Node.js LTS,
bash e curl. Nenhum runtime além do Node roda no host: app e Postgres rodam em containers.

| O quê | Comando |
|---|---|
| Subir tudo (build + banco + seed) | `npm run up` |
| Derrubar tudo que a subida iniciou | `npm run down` |
| Gates (sintaxe + testes automatizados) | `npm run gates` |
| Fluxo do avaliador automatizado (opcional, ~3 min) | `npm run fluxo` (com o produto no ar) |

`npm run up` não precisa de `npm install`: o script só chama `docker compose up -d --build --wait`, que
espera o healthcheck do app. A seed roda a cada boot e é idempotente. `npm run down` remove os containers e
a rede do projeto (o volume do banco fica, então os dados persistem entre subidas). Os gates usam um
Postgres descartável em outro projeto compose (`catraca-gates`) e não expõem portas.

O modo padrão usa o **gateway simulado**, sem nenhuma chave de pagamento.

## Endereços

| | Endereço |
|---|---|
| Produto (`$WEB`) | http://localhost:3000 |
| API de parceiros (`$API`) | http://localhost:3000 (rotas em `/api/partner/...`) |

## Credenciais (seed)

| Conta | E-mail | Senha |
|---|---|---|
| Organizador A | `organizador.a@catraca.dev` | `catraca123` |
| Organizador B | `organizador.b@catraca.dev` | `catraca123` |
| Participante | `participante@catraca.dev` | `catraca123` |
| Chave de parceiro (`$KEY`, cabeçalho `X-Api-Key`) | `catraca-parceiro-local` | — |

São credenciais locais de demonstração. A chave pode ser trocada com `PARTNER_API_KEY=... npm run up`.

## Mapa dos artefatos

| Artefato | Caminho |
|---|---|
| Porta de entrada dos agentes | [`AGENTS.md`](AGENTS.md) (o [`CLAUDE.md`](CLAUDE.md) aponta para ele) |
| PRD: features, Provides/Consumes, grafo, waves, critérios (inclusive cross-feature), fora de escopo | [`docs/prd.md`](docs/prd.md) |
| Arquivo de estado | [`docs/state.json`](docs/state.json) |
| F01 Plataforma e contas | [`docs/features/F01-plataforma/`](docs/features/F01-plataforma/) |
| F02 Gestão de eventos | [`docs/features/F02-eventos/`](docs/features/F02-eventos/) |
| F03 Compra e gateway | [`docs/features/F03-compra/`](docs/features/F03-compra/) |
| F04 API de parceiros | [`docs/features/F04-api-parceiros/`](docs/features/F04-api-parceiros/) |
| F05 Check-in e painel | [`docs/features/F05-checkin-painel/`](docs/features/F05-checkin-painel/) |
| F06 Cancelamento | [`docs/features/F06-cancelamento/`](docs/features/F06-cancelamento/) |

Cada pasta de feature tem `spec.md`, `plan.md`, `contract.md` e `reports/` (relatórios de avaliação,
um arquivo por avaliação, nunca alterados depois do commit).

**PRs da wave paralela (wave 4: F04, F05, F06):**

| Feature | PR | Branch / worktree |
|---|---|---|
| F04 API de parceiros | [#2](https://github.com/Velvorim/catraca-sdd/pull/2) | `feat/F04` · `../catraca-F04` |
| F05 Check-in e painel | [#3](https://github.com/Velvorim/catraca-sdd/pull/3) | `feat/F05` · `../catraca-F05` |
| F06 Cancelamento | [#1](https://github.com/Velvorim/catraca-sdd/pull/1) | `feat/F06` · `../catraca-F06` |

Os três agentes rodaram ao mesmo tempo: primeiros commits às 21:58:11 (F06), 21:58:18 (F05) e 21:58:26 UTC
(F04); últimos commits dos PRs às 21:59:20 (F04), 22:00:29 (F05, merge da main) e 22:01:18 UTC (F06, merge
da main). Os conflitos em `src/app.js` (imports e montagem de rotas) foram
resolvidos nos commits de merge da main em `feat/F05` e `feat/F06`.

## Decisões

**Stack.** Node.js 22 + Express 5 + PostgreSQL 16, HTML gerado no servidor, sem build. O avaliador só
tem Node e Docker, então o produto roda inteiro em containers, e os testes usam `node:test` + `fetch`, sem
dependência de desenvolvimento. Postgres dá transações e lock de linha, que é o que R07 pede. HTML com
formulários POST e redirect 303 é testável com `curl`, e nenhum critério avalia design. Só duas
dependências de runtime: `express` e `pg`.

**R07 sob concorrência.** Toda compra (vitrine e API) passa por uma única função, `purchase()`
([`src/purchase.js`](src/purchase.js)). Dentro de uma transação, ela faz
`SELECT … FROM events WHERE id = $1 FOR UPDATE`, conta as vagas ocupadas (pendentes + confirmados, R05) e
só então insere o ingresso. O lock na linha do evento serializa as compras do mesmo evento, a edição de
lotação (R03) e o cancelamento (R11). Entre ler as vagas e inserir, nenhuma outra transação do mesmo evento
avança. As vagas vêm de uma contagem e não de um contador, então não há valor que possa divergir. A prova:
testes automatizados com 30 compras simultâneas em lotação 5, repetidos em vários eventos (pelo serviço,
pela vitrine e pela API), e o passo 15 do fluxo (`npm run fluxo`), rodado várias vezes contra o produto no ar.

**Resposta assíncrona do gateway.** A compra é gravada `pending` e commitada. Em seguida,
`charge(cardNumber)` ([`src/gateway.js`](src/gateway.js)) é disparado sem `await`, e a resposta HTTP sai
na hora (R06). O gateway simulado resolve uma Promise depois do atraso da tabela do brief, conforme o final
do cartão. A resposta é aplicada com `UPDATE tickets SET status = … WHERE id = $1 AND status = 'pending'`.
Essa condição faz uma resposta tardia não mexer em ingresso que o cancelamento já moveu para
`cancelled` (R11). A recusa vira `declined`, que deixa de contar como vaga ocupada (R08). No boot,
`resumePending()` reenvia ao gateway as compras que ficaram pendentes, para que um restart não as deixe
presas. Só os 4 últimos dígitos do cartão são gravados. `GATEWAY_DELAY_SCALE` (padrão 1) acelera os
atrasos nos testes (0.01).

**Isolamento da avaliação.** Quem implementa não avalia. Cada avaliação é feita por um **subagente novo
do Claude Code, de contexto vazio**. Ele recebe só o caminho do repositório, o commit e o contrato da
feature, e não vê a conversa nem o raciocínio do implementador. O avaliador clona o commit numa pasta vazia,
executa os itens do contrato, grava a evidência (comando + saída HTTP) e escreve um relatório novo em
`docs/features/<F>/reports/`. O avaliador não commita nem corrige código. O relatório é commitado sem
edição, e item reprovado gera correção e uma nova avaliação, com um novo arquivo. Assim foi o ciclo da
F01: o primeiro relatório reprovou um item, o contrato foi corrigido e o segundo relatório aprovou tudo.
Os implementadores da wave 4 também foram subagentes separados, um por worktree.

## Regras de entrega

- Um projeto por repositório.
- Os PRs da wave paralela continuam visíveis no GitHub; as branches podem ser apagadas depois do merge.
