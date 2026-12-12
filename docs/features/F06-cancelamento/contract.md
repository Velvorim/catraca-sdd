# F06 — Contrato de avaliação

## Pré-requisitos

Produto no ar (`npm run up`) no commit avaliado, gateway com atrasos reais. Helpers de F02, F03 e F04
(`criar`, `pub`, `buy`, `comprar`, `api`, `psql`, cookies `a.txt`, `b.txt`, `p.txt`, `n.txt`) e:

```bash
cancelar() { curl -s -b ${2:-a.txt} -o /dev/null -w '%{http_code}\n' -X POST $WEB/org/events/$1/cancel; }
st() { api $API/api/partner/tickets/$1 | head -1; }
```

## Itens

| Item | Como verificar | Esperado |
|---|---|---|
| C01 | Evento W1 (lotação 5, 50,00) publicado; `comprar $W1 a@example.com 4000000000000003` (T5, anote a hora); `comprar $W1 b@example.com 4000000000000001` (T6); `buy n.txt $W1 4000000000000001` (ingresso da vitrine, TV); esperar T6 e TV `confirmed` | ok |
| C02 | `cancelar $W1 b.txt` (organizador B) e `cancelar $W1 p.txt` (participante) e sem cookie | `404`, `403`, `303`; W1 continua na listagem da API |
| C03 | Antes de 30 s de T5: `cancelar $W1` | `303` |
| C04 | Imediatamente e até 10 s: `st $T5`, `st $T6`, status de TV em "Meus ingressos" | T5 `cancelled`; T6 `refunded`; TV **estornado** |
| C05 | `curl -s $WEB/` e `api $API/api/partner/events` | W1 ausente das duas |
| C06 | `comprar $W1 c@example.com 4000000000000001` | `404` `{"error":"event_not_available"}` |
| C07 | `curl -s -b a.txt $WEB/org/events/$W1` | mostra "Cancelado"/"Evento cancelado"; não há formulário de edição nem botões Publicar/Cancelar |
| C08 | POST de edição de W1 (todos os campos válidos) e `curl -s -b a.txt -X POST $WEB/org/events/$W1/publish` | `409` nos dois; W1 continua `cancelled` (`psql "select status from events where id='$W1'"`) |
| C09 | `cancelar $W1` de novo | `409` |
| C10 | 45 s depois de T5: `st $T5` | continua `cancelled` |
| C11 | Painel de W1 (helper `painel` de F05, se F05 já estiver na base; senão `psql "select status,count(*) from tickets where event_id='$W1' group by 1"`) | Vagas disponíveis 0; 2 refunded, 1 cancelled, 0 pending/confirmed |
| C12 | Rascunho W2: `cancelar $W2` | `409`; W2 continua rascunho |
| C13 | `npm run gates` | exit 0, inclui `tests/f06-cancel.test.js` |

## Mapeamento critério → itens

| Critério do PRD | Itens |
|---|---|
| F06-01 | C03, C07, C08, C09, C12 |
| F06-02 | C05, C06 |
| F06-03 | C04 |
| F06-04 | C10 |
| CF-10 (F01→F06) | C02 |
| CF-11 (F02→F06) | C02, C07, C08 |
| CF-12 (F03→F06) | C01, C04, C10, C11 |
