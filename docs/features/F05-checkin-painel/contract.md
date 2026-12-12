# F05 — Contrato de avaliação

## Pré-requisitos

Os itens C01–C04 precisam acontecer em menos de 30 s depois da compra de C2 (cartão lento). Produto no ar (`npm run up`) no commit avaliado. Helpers de F02, F03 e F04 (`criar`, `pub`, `buy`,
`comprar`, `api`, `psql`, cookies `a.txt`, `b.txt`, `p.txt`, `n.txt`) e:

```bash
ci() { curl -s -b ${3:-a.txt} --data-urlencode "code=$2" $WEB/org/events/$1/checkin | grep -o '<p class="checkin-result">[^<]*' | sed 's/.*>//'; }
painel() { curl -s -b a.txt $WEB/org/events/$1 | grep -oE '(Confirmados|Pendentes|Check-ins|Vagas disponíveis|Receita|Estornados): [^<]*'; }
```

## Itens

| Item | Como verificar | Esperado |
|---|---|---|
| C01 | Evento Z1 (lotação 2, 100,00) publicado por A; `buy n.txt $Z1 4000000000000001` (código C1 em "Meus ingressos"); `comprar $Z1 t@example.com 4000000000000004` (C2) | C1 confirma em ≤ 5 s; C2 pendente |
| C02 | Editar Z1: preço 150, lotação 3; `comprar $Z1 u@example.com 4000000000000001`; esperar 5 s; `painel $Z1` | `Confirmados: 2`, `Pendentes: 1`, `Check-ins: 0`, `Vagas disponíveis: 0`, `Receita: R$ 250,00`, `Estornados: 0` |
| C03 | `ci $Z1 $C1`; `ci $Z1 $C1` | `Entrada liberada`; `Ingresso já utilizado` |
| C04 | `ci $Z1 $C2` (pendente) | `Ingresso não confirmado` |
| C05 | `ci $Z1 ZZZZZZZZ` e `ci $Z1 ''` | `Ingresso inválido para este evento` |
| C06 | Evento Z2 de B, ingresso confirmado de Z2 (código C3, comprado pela API); `ci $Z1 $C3` (como A) | `Ingresso inválido para este evento` |
| C07 | `painel $Z1` | `Check-ins: 1`, demais como C02 |
| C08 | `ci $Z1 $(echo $C1 \| tr A-Z a-z)` (minúsculas) | `Ingresso já utilizado` |
| C09 | Ingresso confirmado em evento cancelado: Z3 com um ingresso 0001 confirmado (código C6); cancelar Z3 diretamente no banco `psql "update events set status='cancelled' where id='$Z3'; update tickets set status='refunded' where event_id='$Z3' and status='confirmed'"`; `ci $Z3 $C6`; `painel $Z3` | `Evento cancelado`; `Confirmados: 0`, `Vagas disponíveis: 0`, `Receita: R$ 0,00`, `Estornados: 1` |
| C10 | Como B: `curl -s -b b.txt -w '%{http_code}' --data-urlencode code=$C1 $WEB/org/events/$Z1/checkin` | `404`, corpo sem nome/números de Z1; `psql "select checked_in from tickets where code='$C2'"` inalterado |
| C11 | Como participante (`p.txt`) e visitante (sem cookie), o mesmo POST | `403` e `303 /login`; nenhum ingresso muda |
| C12 | `curl -s -b b.txt $WEB/org/events/$Z1` | `404`; sem a seção `painel` |
| C13 | Ingresso de Z1 comprado pela **vitrine** (C1) e pela **API** contam no painel (C02) e no check-in (C03/C04) | coerente com C02–C04 |
| C14 | `npm run gates` | exit 0, inclui `tests/f05-checkin.test.js` |

## Mapeamento critério → itens

| Critério do PRD | Itens |
|---|---|
| F05-01 | C03, C04, C05, C06, C08, C09 |
| F05-02 | C02, C07, C09 |
| F05-03 | C02 |
| CF-07 (F01→F05) | C11 |
| CF-08 (F02→F05) | C06, C10, C12 |
| CF-09 (F03→F05) | C01, C02, C03, C04, C13 |
