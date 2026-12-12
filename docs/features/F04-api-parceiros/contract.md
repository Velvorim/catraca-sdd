# F04 — Contrato de avaliação

## Pré-requisitos

Produto no ar (`npm run up`) no commit avaliado, gateway com atrasos reais. Helpers de F02/F03
(`WEB`, `FUT`, `a.txt`, `criar`, `pub`) e:

```bash
API=http://localhost:3000; KEY=catraca-parceiro-local
api() { curl -s -w '\n%{http_code}\n' -H "X-Api-Key: $KEY" "$@"; }
comprar() { api -X POST "$API/api/partner/events/$1/purchases" -H 'Content-Type: application/json' -d "{\"buyerEmail\":\"$2\",\"cardNumber\":\"$3\"}"; }
```

## Itens

| Item | Como verificar | Esperado |
|---|---|---|
| C01 | Sem cabeçalho e com `X-Api-Key: errada`, nas três rotas (`GET /events`, `POST /events/x/purchases`, `GET /tickets/x`) | 6 × `401` com corpo exatamente `{"error":"unauthorized"}` |
| C02 | Criar Y1 (lotação 2, 100,00) sem publicar; `api $API/api/partner/events` | 200; Y1 ausente |
| C03 | `comprar $Y1 a@example.com 4000000000000001` (rascunho) | `404` `{"error":"event_not_available"}` |
| C04 | Publicar Y1; listagem | Y1 presente com exatamente as chaves `id,name,startsAt,priceCents,availableSeats`; `priceCents` 10000, `availableSeats` 2, `startsAt` ISO 8601 com offset |
| C05 | `comprar $Y1 t2@example.com 4000000000000004` | `202` com exatamente `ticketId`, `code`, `status:"pending"`; listagem mostra `availableSeats` 1 |
| C06 | `api $API/api/partner/tickets/$T` | 200 com exatamente `ticketId,code,eventId,status,checkedIn`; `status` `pending`, `checkedIn` false |
| C07 | `comprar $Y1 x@example.com 4000000000000001`; em ≤ 5 s consultar | `confirmed`; `availableSeats` 0 |
| C08 | Antes de 30 s do C05: `comprar $Y1 y@example.com 4000000000000001` | `409` `{"error":"sold_out"}` |
| C09 | 45 s depois do C05: consultar o ingresso do C05 e a listagem | `declined`; `availableSeats` 1 |
| C10 | (rode logo depois do C08, antes do C09, enquanto Y1 está esgotado) Ordem dos erros: `comprar $Y1 x@example.com 123` com Y1 esgotado; `comprar evt_inexistente x@example.com 123`; `comprar evt_inexistente x@example.com 4000000000000001`; corpo `{}`; corpo `não-json`; `buyerEmail` `sem-arroba` | `422 invalid_request`, `422 invalid_request`, `404 event_not_available`, `422`, `422`, `422` |
| C11 | `api $API/api/partner/tickets/tkt_nao_existe` | `404` `{"error":"ticket_not_found"}` |
| C12 | Rajada: evento novo lotação 5 publicado; `seq 30 \| xargs -P 30 -I{} curl -s -o /dev/null -w "%{http_code}\n" -X POST "$API/api/partner/events/$E/purchases" -H "X-Api-Key: $KEY" -H "Content-Type: application/json" -d '{"buyerEmail":"carga{}@example.com","cardNumber":"4000000000000001"}' \| sort \| uniq -c` | `5 202` e `25 409` |
| C13 | Repetir C12 em outro evento novo (2ª rodada) e depois em mais três | sempre `5 202` / `25 409`; após 10 s a listagem mostra `availableSeats` 0 |
| C14 | Ingresso comprado na vitrine (F03) consultado pela API pelo id (`psql "select id from tickets where user_id is not null limit 1"`) | 200 com o mesmo `code` exibido em "Meus ingressos" |
| C15 | Compra pela API não cria vínculo: `psql "select user_id from tickets where id='$T'"` | vazio (NULL) |
| C16 | `npm run gates` | exit 0, inclui `tests/f04-partner.test.js` |

## Mapeamento critério → itens

| Critério do PRD | Itens |
|---|---|
| F04-01 | C04, C05, C06, C11 |
| F04-02 | C01 |
| F04-03 | C03, C08, C10 |
| F04-04 | C11 |
| F04-05 | C12, C13, C16 |
| CF-04 (F01→F04) | C01, C04 (chave do README aceita) |
| CF-05 (F02→F04) | C02, C03, C04 |
| CF-06 (F03→F04) | C05, C07, C09, C14, C15 |
