# Catraca — PRD

Venda de ingressos para eventos pequenos (shows em bar, workshops, meetups). Este PRD transforma o
brief da fundadora em features rastreáveis. As regras **R01–R13** são as do brief e estão transcritas
no Anexo A; todo critério cita as regras que verifica.

## 1. Sumário

MVP web com quatro atores — visitante, participante, organizador e parceiro (API) — em que a venda
respeita a lotação mesmo sob compras simultâneas, o pagamento passa por um gateway simulado assíncrono
e o cancelamento de evento propaga para os ingressos. A primeira tentativa falhou na **integração**
entre features; por isso cada dependência do grafo tem um critério cross-feature (`CF-xx`).

## 2. Usuários

| Ator | Como entra | O que faz |
|---|---|---|
| Visitante | sem login | vê a vitrine |
| Participante | cria conta (nome, e-mail, senha) | entra, sai, compra, vê "Meus ingressos" |
| Organizador | conta da seed | cria, edita, publica, cancela os próprios eventos; check-in; painel |
| Parceiro | cabeçalho `X-Api-Key` | lista eventos, compra, consulta ingresso |

Status do ingresso (rótulo / valor na API): pendente/`pending`, confirmado/`confirmed`,
recusado/`declined`, cancelado/`cancelled`, estornado/`refunded`. Check-in é o campo à parte `checkedIn`.

## 3. Features

### F01 — Plataforma e contas (fundação)
Servidor web + Postgres em Docker, esquema do banco, seed idempotente, sessões, cadastro/login/logout
do participante, login do organizador, guarda de papel (`requireRole`), layout HTML e harness
(`npm run up | down | gates`).
- **Provides:** app Express (`src/app.js`) com registro de rotas; `db`/`tx` (`src/db.js`); esquema
  completo (`users`, `sessions`, `events`, `tickets`); `currentUser(req)` e `requireRole(role)`
  (`src/auth.js`); `page()`/`esc()` (`src/views.js`); seed com 2 organizadores e 1 participante;
  chave de parceiro em `PARTNER_API_KEY`; helper de testes (`tests/helpers.js`).
- **Consumes:** nada.

### F02 — Gestão de eventos (organizador)
Área `/org`: lista dos próprios eventos, criação (rascunho), página de gestão com URL própria
`/org/events/:id`, edição, publicação.
- **Provides:** `getOwnedEvent(userId, eventId)` (escopo do dono, R13); `seats(client, event)` com
  vagas ocupadas/disponíveis (R05); status `draft | published | cancelled`; `manageSections` — ganchos
  onde outras features injetam blocos na página de gestão; `formatStartsAt()`.
- **Consumes:** F01 (app, banco, `requireRole('organizer')`, layout).

### F03 — Compra e gateway
Vitrine `/`, compra pela vitrine, "Meus ingressos", serviço de compra único (`purchase`) e gateway
simulado assíncrono.
- **Provides:** `purchase(eventId, {buyerEmail, cardNumber, userId})` → `{ticket}` ou
  `{error: invalid_request|event_not_available|sold_out}`; `validatePurchase()`; o ingresso nasce
  `pending` com `price_cents` do momento; aplicação da resposta do gateway **só** sobre ingresso ainda
  `pending`; código único de 8 caracteres.
- **Consumes:** F01 (sessão do participante, banco), F02 (evento publicado, `seats`).

### F04 — API de parceiros
`GET /api/partner/events`, `POST /api/partner/events/:id/purchases`, `GET /api/partner/tickets/:id`,
contrato fixo do brief, autenticação por `X-Api-Key`.
- **Provides:** a API pública de parceiros.
- **Consumes:** F01 (app, `PARTNER_API_KEY`), F02 (eventos publicados, `seats`), F03 (`purchase`,
  `validatePurchase`, ingressos).

### F05 — Check-in e painel
Bloco de check-in e painel na página de gestão.
- **Provides:** `checkIn(eventId, code)` com as mensagens de R10; `panel(eventId)` com os números de R12.
- **Consumes:** F01 (guarda de papel), F02 (`getOwnedEvent`, `manageSections`, `seats`), F03 (ingressos,
  `price_cents`, status).

### F06 — Cancelamento de evento
Botão de cancelar na página de gestão; transição dos ingressos; bloqueio de edição/republicação.
- **Provides:** `cancelEvent(userId, eventId)`.
- **Consumes:** F01 (guarda de papel), F02 (`getOwnedEvent`, status, `manageSections`), F03 (ingressos
  e a regra "gateway só altera pendente").

## 4. Grafo de dependências e waves

| Feature | Depende de |
|---|---|
| F01 | — |
| F02 | F01 |
| F03 | F01, F02 |
| F04 | F01, F02, F03 |
| F05 | F01, F02, F03 |
| F06 | F01, F02, F03 |

```mermaid
graph TD
  F01[F01 Plataforma e contas] --> F02[F02 Gestão de eventos]
  F01 --> F03[F03 Compra e gateway]
  F02 --> F03
  F01 --> F04[F04 API de parceiros]
  F02 --> F04
  F03 --> F04
  F01 --> F05[F05 Check-in e painel]
  F02 --> F05
  F03 --> F05
  F01 --> F06[F06 Cancelamento]
  F02 --> F06
  F03 --> F06
```

**Waves** (uma wave começa quando todas as anteriores estão concluídas):

- **Wave 1:** F01 (fundação)
- **Wave 2:** F02
- **Wave 3:** F03
- **Wave 4 (paralela):** F04, F05, F06 — cada uma em branch/worktree própria, integradas por PR.
  Pontos de conflito esperados: `src/app.js` (registro de rotas) e a página de gestão; mitigados pelo
  gancho `manageSections` de F02.

## 5. Critérios de aceite

Formato: `ID — descrição (regras)`. Os critérios `CF-xx` são cross-feature e nomeiam a aresta do grafo.

### F01 — Plataforma e contas
- **F01-01** — Em um clone limpo, `npm run up` sobe produto e banco com a seed carregada; `GET /health` responde 200.
- **F01-02** — `npm run down` encerra todos os containers do projeto e a porta 3000 para de responder; `npm run up` de novo sobe sem erro e a seed roda de novo sem erro.
- **F01-03** — A seed cria organizador A, organizador B e o participante; as credenciais do README fazem login.
- **F01-04** — Participante cria conta (nome, e-mail, senha), entra e sai; e-mail repetido é rejeitado.
- **F01-05** — Visitante e participante que acessam `/org` não veem a área de organizador (R13).
- **F01-06** — `npm run gates` roda testes automatizados e passa; o modo padrão usa o gateway simulado sem nenhuma chave.

### F02 — Gestão de eventos
- **F02-01** — Organizador cria evento com nome, data/hora, local, lotação ≥ 1 e preço > 0; dados inválidos são rejeitados (R01).
- **F02-02** — Data de início no passado é rejeitada ao criar e ao editar (R01).
- **F02-03** — Evento nasce rascunho; só a publicação o torna `published` (o status que a vitrine e a API filtram; a exibição na vitrine é verificada em CF-03 e na API em CF-05) (R02).
- **F02-04** — Cada evento tem página de gestão em `/org/events/:id`, onde se edita e publica (R04).
- **F02-05** — Reduzir a lotação abaixo das vagas ocupadas é rejeitado; aumentar é aceito (R03, R05).
- **F02-06** — Organizador B não vê evento de A na lista nem pelo endereço direto (nenhum nome, número ou ingresso) (R13).
- **CF-01 (F01→F02)** — O organizador A da seed, logado pela sessão de F01, chega à área `/org` e cria um evento; o participante da seed recebe acesso negado na mesma URL (R13).

### F03 — Compra e gateway
- **F03-01** — Participante compra na vitrine com cartão de 16 dígitos; a compra nasce pendente e é respondida sem esperar o gateway (R06).
- **F03-02** — Cartão final 0001 confirma em até 5 s; final 0002/outros recusam em 2–5 s; 0003 aprova e 0004 recusa em 30–40 s (R08).
- **F03-03** — Pendente ocupa vaga até a resposta; a recusa libera a vaga (R05, R08).
- **F03-04** — Sem vaga, a vitrine exibe **Ingressos esgotados** no lugar da compra e como resposta à tentativa (R07).
- **F03-05** — Compras simultâneas nunca fazem as vagas ocupadas passarem da lotação (R07).
- **F03-06** — "Meus ingressos" mostra evento, status (rótulo) e código único de cada ingresso do participante (R09).
- **F03-07** — Cartão sem 16 dígitos é rejeitado sem criar ingresso.
- **CF-02 (F01→F03)** — Um participante criado pelo cadastro de F01 compra na vitrine e o ingresso aparece em "Meus ingressos" dele, e não no de outro participante (R09).
- **CF-03 (F02→F03)** — Evento publicado em F02 aparece na vitrine com as vagas de `seats` e aceita compra; rascunho não aceita compra; depois de vender, reduzir a lotação abaixo das vagas ocupadas é rejeitado (R02, R03, R05).

### F04 — API de parceiros
- **F04-01** — As três rotas seguem o contrato fixo: campos, status HTTP e códigos de erro.
- **F04-02** — Sem `X-Api-Key` ou com chave inválida, as três rotas respondem 401 `{"error":"unauthorized"}`.
- **F04-03** — Ordem de erros da compra: 422 `invalid_request` → 404 `event_not_available` → 409 `sold_out` (R02, R07).
- **F04-04** — `GET /api/partner/tickets/:id` inexistente → 404 `ticket_not_found`.
- **F04-05** — Em duas rodadas, cada uma em evento novo com lotação 5, 30 compras simultâneas resultam em exatamente 5 respostas 202 e 25 respostas 409 (R07).
- **CF-04 (F01→F04)** — A chave `PARTNER_API_KEY` configurada pela plataforma (e documentada no README) autentica as rotas; qualquer outra não (R13 não se aplica a parceiro; acesso por chave).
- **CF-05 (F02→F04)** — Evento criado em F02 só aparece na listagem da API depois de publicado, com `priceCents` e `availableSeats` iguais às vagas de R05; rascunho recebe 404 na compra (R02, R05).
- **CF-06 (F03→F04)** — Compra pela API usa o mesmo `purchase` da vitrine: ocupa vaga (`availableSeats` cai), é resolvida pelo gateway (0001 → `confirmed`, 0004 → `declined` e a vaga volta) e não fica vinculada a conta de participante (R05, R06, R08).

### F05 — Check-in e painel
- **F05-01** — O check-in exibe, para a primeira situação verdadeira, exatamente: Ingresso inválido para este evento / Evento cancelado / Ingresso não confirmado / Ingresso já utilizado / Entrada liberada (R10).
- **F05-02** — O painel mostra Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita e Estornados conforme as definições de R12.
- **F05-03** — A receita soma o preço vigente no momento de cada compra (R03, R12).
- **CF-07 (F01→F05)** — Participante ou visitante que envia o formulário de check-in de um evento recebe acesso negado e nenhum ingresso muda (R13).
- **CF-08 (F02→F05)** — Check-in e painel aparecem na página de gestão de F02 só para o dono; o organizador B no endereço do evento de A não vê painel nem consegue fazer check-in; código de evento de B no check-in de A → Ingresso inválido para este evento (R04, R10, R13).
- **CF-09 (F03→F05)** — Ingressos vendidos por F03 (vitrine e API) entram no painel e no check-in: confirmado → Entrada liberada; pendente → Ingresso não confirmado; após mudar o preço, a receita soma os dois preços (R03, R10, R12).

### F06 — Cancelamento
- **F06-01** — Organizador cancela evento publicado; o cancelamento é irreversível: não pode ser editado nem republicado (R11).
- **F06-02** — Evento cancelado sai da vitrine e da listagem da API, e a compra pela API responde 404 `event_not_available` (R02, R11).
- **F06-03** — Em até 10 s, confirmados viram estornados e pendentes viram cancelados (R11).
- **F06-04** — Resposta do gateway que chega depois não muda o status de nenhum deles (R08, R11).
- **CF-10 (F01→F06)** — Participante ou visitante que envia o cancelamento recebe acesso negado e o evento continua publicado (R13).
- **CF-11 (F02→F06)** — O botão de cancelar fica na página de gestão de F02; depois de cancelar, a página não oferece edição nem publicação e um POST de edição é rejeitado; o organizador B não consegue cancelar evento de A (R04, R11, R13).
- **CF-12 (F03→F06)** — Ingressos de F03 (vitrine e API) são afetados: um confirmado (0001) vira `refunded` e um pendente lento (0003) vira `cancelled` e continua `cancelled` depois de 40 s; vagas disponíveis ficam 0 (R05, R08, R11).

### Integração na main (todas as features)
- **INT-01** — O Fluxo do avaliador (passos 1–17 do desafio), automatizado em `scripts/fluxo.sh`, passa contra a main a partir de um clone limpo. Cobre o painel de E1/E3/E4 batendo com o estado dos ingressos (R12) e compras pela API contando em lotação, painel, check-in e cancelamento.

### Rastreabilidade das regras

| Regra | Critérios |
|---|---|
| R01 | F02-01, F02-02 |
| R02 | F02-03, CF-03, F04-03, CF-05, F06-02 |
| R03 | F02-05, CF-03, F05-03, CF-09 |
| R04 | F02-04, CF-08, CF-11 |
| R05 | F02-05, F03-03, CF-03, CF-05, CF-06, CF-12 |
| R06 | F03-01, CF-06 |
| R07 | F03-04, F03-05, F04-03, F04-05 |
| R08 | F03-02, F03-03, CF-06, F06-04, CF-12 |
| R09 | F03-06, CF-02 |
| R10 | F05-01, CF-08, CF-09 |
| R11 | F06-01, F06-02, F06-03, F06-04, CF-11, CF-12 |
| R12 | F05-02, F05-03, CF-09, INT-01 |
| R13 | F01-05, F02-06, CF-01, CF-07, CF-08, CF-10, CF-11 |

## 6. Fora de escopo

- Deploy e qualquer ambiente além do local.
- Gateway de pagamento real, e-mail e notificações.
- App mobile e qualidade visual (HTML simples gerado no servidor).
- Cadastro de organizador pelo produto (só seed).
- Mais de um ingresso por compra, mapa de assentos, cancelamento ou transferência de ingresso pelo participante.
- Atualização em tempo real (recarregar a página basta).
- Fuso horário configurável: o produto usa `America/Sao_Paulo` (UTC−03:00) fixo.
- Recuperação de senha, edição de perfil, exclusão de evento.

## Anexo A — Regras do brief

- **R01** Evento: nome, data/hora de início, local, lotação (inteiro ≥ 1), preço (> 0). Início no futuro ao criar e editar.
- **R02** Nasce rascunho; só publicado e não cancelado aparece na vitrine e na API e aceita compras.
- **R03** Lotação nunca menor que vagas ocupadas; mudança de preço vale só para compras posteriores.
- **R04** Página de gestão com URL própria: editar, publicar, cancelar, check-in, painel.
- **R05** Ocupadas = pendentes + confirmados; disponíveis = lotação − ocupadas; em cancelado, zero.
- **R06** Uma compra = um ingresso, pela vitrine ou API; nasce pendente, já ocupa vaga, responde sem esperar o gateway.
- **R07** Sem vaga: vitrine "Ingressos esgotados", API `sold_out`; ocupadas nunca passam da lotação, nem com concorrência.
- **R08** Gateway aprova → confirmado; recusa → recusado e vaga liberada.
- **R09** Código único por ingresso; "Meus ingressos" mostra evento, status e código.
- **R10** Check-in: primeira situação verdadeira (inválido → cancelado → não confirmado → já utilizado → liberada).
- **R11** Cancelamento irreversível; sai da vitrine/API; sem edição/republicação; em ≤ 10 s confirmados→estornados, pendentes→cancelados; resposta tardia do gateway não muda nada.
- **R12** Painel: Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita (preço de cada compra), Estornados.
- **R13** Organizador só vê/opera os próprios eventos, inclusive por URL direta; participante e visitante não acessam a área.
