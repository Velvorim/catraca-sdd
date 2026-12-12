# F04 — API de parceiros · Spec

Wave 4 (paralela com F05 e F06). Complexidade: simples. Consome F01 (app, `PARTNER_API_KEY`), F02
(`formatStartsAt`, regra de vagas R05) e F03 (`purchase`, ingressos).

## Decisões técnicas

- Router `src/partner.js` montado em `/api/partner` **antes** de qualquer parser de corpo: o middleware de
  chave roda primeiro, para que o 401 venha antes do 422 (a ordem do contrato é "depois da chave").
- Chave: `X-Api-Key` comparada a `process.env.PARTNER_API_KEY` com `crypto.timingSafeEqual` sobre os
  SHA-256 (tamanho fixo). Ausente, vazia ou diferente → 401 `{"error":"unauthorized"}`.
- Corpo: `express.json()` só neste router. JSON malformado, corpo que não é objeto, campo ausente,
  e-mail mal formado ou cartão sem 16 dígitos → 422 `{"error":"invalid_request"}` (o erro do parser é
  tratado no próprio router).
- Compra: delega a `purchase(eventId, {buyerEmail, cardNumber})` de F03 — nenhuma regra de vaga ou de
  status é reimplementada aqui. Mapeamento: `invalid_request` 422, `event_not_available` 404,
  `sold_out` 409, sucesso 202. `userId` é `null`: a compra não vincula conta de participante.
- Listagem: uma query com `status='published'` e a contagem de `pending`+`confirmed` por evento
  (mesma definição de `seats`, R05); ordenada por `starts_at`. `priceCents` é o preço vigente;
  `startsAt` via `formatStartsAt` (ISO com `-03:00`).
- Respostas sempre `application/json`; rota desconhecida em `/api/partner/*` (com chave) → 404
  `{"error":"not_found"}`.

## Contrato (fixo pelo brief)

| Rota | Sucesso | Erros |
|---|---|---|
| `GET /api/partner/events` | 200 `[{id, name, startsAt, priceCents, availableSeats}]` | 401 |
| `POST /api/partner/events/{eventId}/purchases` `{buyerEmail, cardNumber}` | 202 `{ticketId, code, status:"pending"}` | 401, 422 `invalid_request`, 404 `event_not_available`, 409 `sold_out` |
| `GET /api/partner/tickets/{ticketId}` | 200 `{ticketId, code, eventId, status, checkedIn}` | 401, 404 `ticket_not_found` |

A consulta de ingresso vale para qualquer canal (vitrine ou API).

## Testes

`tests/f04-partner.test.js`: 401 nas três rotas (sem chave e chave errada), formato exato dos campos,
rascunho fora da listagem e compra 404, ordem 422→404→409, JSON malformado → 422, 30 compras
simultâneas → 5×202 e 25×409 (duas rodadas), consulta de ingresso da vitrine, `ticket_not_found`.
