# F03 — Contrato de avaliação

## Pré-requisitos

Produto no ar (`npm run up`) no commit avaliado, gateway com os atrasos reais (padrão). Variáveis e
helpers do contrato de F02 (`WEB`, `FUT`, `a.txt` do organizador A, `criar`) e:

```bash
pub() { curl -s -b a.txt -o /dev/null -X POST $WEB/org/events/$1/publish; }
buy() { curl -s -b $1 -o /dev/null -w '%{http_code}\n' --data-urlencode "cardNumber=$3" $WEB/events/$2/buy; }
psql() { docker compose exec -T db psql -U catraca -tA -c "$1"; }
# participante novo pela interface
EM=p$RANDOM@example.com; curl -s -c n.txt -o /dev/null --data-urlencode name=Nova --data-urlencode email=$EM --data-urlencode password=segredo1 $WEB/signup
```

## Itens

| Item | Como verificar | Esperado |
|---|---|---|
| C01 | Criar e publicar evento `X1` (lotação 2, 100); `curl -s $WEB/` | X1 na vitrine com "Vagas disponíveis: 2" |
| C02 | `time buy n.txt $X1 4000000000000001`; logo em seguida `curl -s -b n.txt $WEB/my-tickets` | `303` em < 1 s; a linha de X1 mostra **pendente** e um código de 8 caracteres |
| C03 | Recarregar "Meus ingressos" até 5 s depois | **confirmado**, mesmo código |
| C04 | `buy n.txt $X1 4000000000000004`; vitrine | a vitrine mostra "Vagas disponíveis: 0" e **Ingressos esgotados** no lugar do formulário |
| C05 | Dentro de 30 s: `buy n.txt $X1 4000000000000001` | `409` e corpo com **Ingressos esgotados**; nenhum ingresso novo (`psql "select count(*) from tickets where event_id='$X1'"` = 2) |
| C06 | 45 s depois do C04: "Meus ingressos" e vitrine | o 2º ingresso está **recusado**; X1 volta a "Vagas disponíveis: 1" |
| C07 | Evento `X2` lotação 1; `buy n.txt $X2 4000000000000002`; após 5 s vitrine | recusado em 2–5 s; vaga volta a 1 |
| C08 | `buy n.txt $X2 123` e `buy n.txt $X2 40000000000000011` | `422`; nenhum ingresso criado |
| C09 | Rascunho `X3` (não publicado): `buy n.txt $X3 4000000000000001` | `404` |
| C10 | `curl -s -b p.txt $WEB/my-tickets` (participante da seed) | não mostra os ingressos de `n.txt` |
| C11 | Visitante `buy` sem cookie | `303` para `/login`; organizador A → `403` |
| C12 | Evento `X4` lotação 5; 30 compras simultâneas pela vitrine com sessões do participante: `seq 30 \| xargs -P 30 -I{} sh -c "curl -s -b n.txt -o /dev/null -w '%{http_code}\n' --data-urlencode cardNumber=4000000000000001 $WEB/events/$X4/buy" \| sort \| uniq -c` | exatamente `5 303` e `25 409`; `psql "select count(*) from tickets where event_id='$X4' and status in ('pending','confirmed')"` = 5 |
| C13 | Repetir C12 em mais dois eventos novos | mesmo resultado nas duas rodadas |
| C14 | Depois do C06 (X1 com 1 confirmado): `buy n.txt $X1 4000000000000001` (2 ocupadas); editar a lotação de X1 para `1` pela gestão de A | `422` com "A lotação não pode ser menor que as vagas ocupadas (2)"; editar para `3` → `303` |
| C15 | Gravação do cartão: `psql "select card_last4 from tickets limit 3"` e `psql "select count(*) from information_schema.columns where table_name='tickets' and column_name ilike '%card%'"` | só os 4 últimos dígitos; nenhuma coluna com o número completo |
| C16 | `npm run gates` | exit 0, inclui `tests/f03-purchase.test.js` (concorrência e `settle`) |

## Mapeamento critério → itens

| Critério do PRD | Itens |
|---|---|
| F03-01 | C02 |
| F03-02 | C03, C06, C07 |
| F03-03 | C04, C06, C07 |
| F03-04 | C04, C05 |
| F03-05 | C12, C13, C16 |
| F03-06 | C02, C03 |
| F03-07 | C08 |
| CF-02 (F01→F03) | C02 (conta criada pelo cadastro), C10, C11 |
| CF-03 (F02→F03) | C01, C09, C14 |
