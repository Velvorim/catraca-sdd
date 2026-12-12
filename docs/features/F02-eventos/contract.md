# F02 — Contrato de avaliação

## Pré-requisitos

Produto no ar (`npm run up`) no commit avaliado. Variáveis:

```bash
WEB=http://localhost:3000
FUT=$(node -e "d=new Date(Date.now()+30*864e5);console.log(d.toISOString().slice(0,10)+'T20:00')")
ONTEM=$(node -e "d=new Date(Date.now()-864e5);console.log(d.toISOString().slice(0,10)+'T20:00')")
curl -s -c a.txt -o /dev/null -d 'email=organizador.a@catraca.dev&password=catraca123' $WEB/login
curl -s -c b.txt -o /dev/null -d 'email=organizador.b@catraca.dev&password=catraca123' $WEB/login
curl -s -c p.txt -o /dev/null -d 'email=participante@catraca.dev&password=catraca123' $WEB/login
criar() { curl -s -b a.txt -o /dev/null -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=$1" --data-urlencode "startsAt=$2" --data-urlencode "venue=Bar do Zé" --data-urlencode "capacity=$3" --data-urlencode "price=$4" $WEB/org/events; }
```

## Itens

| Item | Como verificar | Esperado |
|---|---|---|
| C01 | `criar "E1 $RANDOM" $FUT 2 100,00` | `303 …/org/events/evt_…`; guardar o id em `E1` |
| C02 | `curl -s -b a.txt $WEB/org/events/$E1` | 200; mostra nome, "Rascunho", lotação 2, R$ 100,00, um formulário de edição e um botão Publicar |
| C03 | `docker compose exec -T db psql -U catraca -tA -c "select status from events where id='$E1'"` | `draft` |
| C04 | `criar "Passado" $ONTEM 2 100` | `422`, corpo com "A data de início precisa estar no futuro" |
| C05 | `criar "" $FUT 0 0` e `criar "X" $FUT 1 0` | `422` com mensagem de nome/lotação e de preço |
| C06 | Editar E1 com `startsAt=$ONTEM` (POST `/org/events/$E1` com todos os campos) | `422` com "A data de início precisa estar no futuro"; E1 inalterado |
| C07 | `curl -s -b a.txt -X POST $WEB/org/events/$E1/publish`; status no banco (como C03); página de gestão; publicar de novo | `303`; `published`; a gestão mostra "Publicado" e não mostra mais o botão Publicar; a 2ª publicação responde `409` |
| C08 | Editar E1 para lotação 5 e preço 150 | `303`; gestão mostra lotação 5 e R$ 150,00 |
| C09 | Com 2 ingressos `pending` de E1 inseridos no banco: `docker compose exec -T db psql -U catraca -c "INSERT INTO tickets(id,event_id,buyer_email,code,status,price_cents) VALUES ('tkt_c09a','$E1','x@x.com','C09AAAAA','pending',100),('tkt_c09b','$E1','x@x.com','C09BBBBB','confirmed',100)"`, editar lotação para 1 | `422` com "A lotação não pode ser menor que as vagas ocupadas (2)"; editar para 2 → `303` |
| C10 | `curl -s -b b.txt $WEB/org` | 200 sem o nome de E1 |
| C11 | `curl -s -b b.txt -w '%{http_code}' $WEB/org/events/$E1` | `404`; o corpo não contém o nome, a lotação, o preço nem códigos de E1 |
| C12 | `curl -s -b b.txt -o /dev/null -w '%{http_code}' -X POST $WEB/org/events/$E1/publish` e edição por B | `404`; E1 inalterado |
| C13 | `curl -s -b p.txt -w '%{http_code}' $WEB/org/events/$E1` e `curl -s -w '%{http_code}' $WEB/org/events/$E1` | `403` sem dados; `303` para `/login` |
| C14 | `npm run gates` | exit 0, inclui `tests/f02-events.test.js` |

## Mapeamento critério → itens

| Critério do PRD | Itens |
|---|---|
| F02-01 | C01, C05 |
| F02-02 | C04, C06 |
| F02-03 | C02, C03, C07 |
| F02-04 | C02, C08 |
| F02-05 | C08, C09 |
| F02-06 | C10, C11, C12 |
| CF-01 (F01→F02) | C01 (sessão de A da seed), C13 |
