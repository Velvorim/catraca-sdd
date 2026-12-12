# AGENTS.md — porta de entrada dos agentes

Catraca: venda de ingressos para eventos pequenos. Leia este arquivo inteiro antes de qualquer tarefa.

## Comandos

| O quê | Comando | Observação |
|---|---|---|
| Subir tudo (com seed) | `npm run up` | `docker compose up -d --build --wait`; produto em http://localhost:3000 |
| Derrubar tudo | `npm run down` | encerra todos os containers do projeto; o volume do banco fica (a seed é idempotente) |
| Gates | `npm run gates` | `node --check` em `src/` e `tests/` + `node:test` num Postgres descartável (projeto compose `catraca-gates`) |
| Fluxo do avaliador | `npm run fluxo` | `scripts/fluxo.sh`: passos 2–16 do desafio contra o produto no ar (~3 min, atrasos reais) |

Pré-requisitos: Docker com Compose v2, Node.js LTS, Git, bash e curl. Nada mais roda no host.

## Mapa dos artefatos

| Artefato | Caminho |
|---|---|
| PRD (features, Provides/Consumes, grafo, waves, critérios, fora de escopo) | `docs/prd.md` |
| Feature N: spec, plano, contrato, relatórios | `docs/features/F0N-*/{spec.md,plan.md,contract.md,reports/}` |
| Estado do projeto | `docs/state.json` |
| Código | `src/` (um módulo por feature: `auth.js` F01, `events.js` F02, `purchase.js`/`gateway.js`/`storefront.js` F03, `partner.js` F04, `checkin.js` F05, `cancel.js` F06) |
| Testes (rodam nos gates) | `tests/f0N-*.test.js` |

## Regras do projeto (não negociáveis)

1. **Regras de negócio R01–R13** estão no PRD (Anexo A). Todo critério cita as regras que verifica.
2. **Uma única porta para criar ingresso:** `purchase()` em `src/purchase.js`. Vitrine e API chamam essa função; ninguém insere em `tickets` por fora.
3. **Lock do evento:** compra, edição de lotação e cancelamento fazem `SELECT … FROM events … FOR UPDATE` dentro de `tx()`. É isso que garante R07 e R03 sob concorrência. Não troque por contador em memória.
4. **Gateway só altera ingresso pendente:** `settle()` usa `WHERE status = 'pending'`. É isso que garante R11 contra resposta tardia.
5. **Vagas por contagem:** `seats()` em `src/events.js` é a única definição de R05. Não duplique a regra.
6. **Área do organizador:** tudo sob `/org` passa por `requireRole('organizer')` (em `src/app.js`) e toda leitura de evento usa `getOwnedEvent()` (escopo do dono no SQL). Evento de outro organizador responde 404 sem dados (R13).
7. **Página de gestão:** blocos novos entram por `manageSections.push(...)`, não editando o template de F02.
8. **Esquema:** `src/schema.sql`, idempotente (`IF NOT EXISTS`). Coluna nova entra como `ALTER TABLE … ADD COLUMN IF NOT EXISTS` no fim do arquivo.
9. **Sem segredos reais:** o modo padrão usa o gateway simulado; a chave de parceiro local é uma credencial de demonstração em `compose.yaml` (`PARTNER_API_KEY`), documentada no README.
10. **Testes:** cada feature adiciona `tests/f0N-*.test.js`; os gates precisam passar antes de abrir PR. Nos testes, `GATEWAY_DELAY_SCALE=0.01`.

## Fluxo de trabalho por feature

1. Leia `docs/prd.md` (a feature, o que ela consome e os critérios `CF-xx` dela) e `docs/features/<F>/spec.md` + `plan.md`.
2. Implemente seguindo o plano, numa branch `feat/<F>` (wave paralela: em worktree própria).
3. `npm run gates` verde → commit → PR para `main`.
4. **Quem implementou não avalia.** A avaliação é feita por um agente novo, de contexto vazio, que recebe só o contrato (`contract.md`) e o commit. Ele escreve um relatório **novo** em `docs/features/<F>/reports/AAAA-MM-DD-HHMM-<commit>.md` (data, commit, ferramenta, modelo, veredito por item, evidência).
5. Relatórios são imutáveis depois de commitados. Item reprovado → correção → nova avaliação → novo relatório.
6. Atualize `docs/state.json` (status e caminho do relatório mais recente).
