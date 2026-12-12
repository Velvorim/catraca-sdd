#!/usr/bin/env bash
# Fluxo do avaliador (passos 2–16 do desafio) automatizado com curl, contra o produto no ar.
# Uso: npm run up && npm run fluxo     (leva ~3 min: usa os atrasos reais do gateway)
set -u
WEB=${WEB:-http://localhost:3000}
API=${API:-$WEB}
KEY=${KEY:-catraca-parceiro-local}
PASS=catraca123
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
FAILS=0
T0=$(date +%s)

ok()   { printf '  \033[32mOK\033[0m   %s\n' "$1"; }
bad()  { printf '  \033[31mFALHA\033[0m %s  (obtido: %s)\n' "$1" "$2"; FAILS=$((FAILS + 1)); }
eq()   { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 — esperado [$3]" "$2"; fi; }
has()  { if printf '%s' "$2" | grep -qF -- "$3"; then ok "$1"; else bad "$1 — esperado conter [$3]" "$(printf '%s' "$2" | head -c 200)"; fi; }
hasnt(){ if printf '%s' "$2" | grep -qF -- "$3"; then bad "$1 — não deveria conter [$3]" "..."; else ok "$1"; fi; }
step() { printf '\n\033[1m[%3ss] %s\033[0m\n' "$(( $(date +%s) - T0 ))" "$1"; }
json() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let o;try{o=JSON.parse(s)}catch{return console.log("")}const v=process.argv[1].split(".").reduce((a,k)=>a==null?a:a[k],o);console.log(v===undefined?"":typeof v==="object"?JSON.stringify(v):v)})' "$1"; }
listed(){ node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const e=JSON.parse(s).find(e=>e.id===process.argv[1]);console.log(e?process.argv[2].split(",").map(k=>e[k]).join(" "):"ausente")})' "$1" "$2"; }
date_in(){ node -e 'const d=new Date(Date.now()+Number(process.argv[1])*864e5-3*3600e3);console.log(d.toISOString().slice(0,10)+"T20:00")' -- "$1"; }
wait_until(){ local t=$1; while [ "$(date +%s)" -lt "$t" ]; do sleep 1; done; }

login()  { curl -s -c "$TMP/$1" -o /dev/null -w '%{http_code}' --data-urlencode "email=$2" --data-urlencode "password=$3" "$WEB/login"; }
get()    { curl -s -b "$TMP/$1" "$WEB$2"; }
create() { # jar nome dias lotação preço → imprime "status id"
  curl -s -b "$TMP/$1" -o /dev/null -w '%{http_code} %{redirect_url}' --data-urlencode "name=$2" --data-urlencode "startsAt=$(date_in "$3")" \
    --data-urlencode "venue=Bar do Fluxo" --data-urlencode "capacity=$4" --data-urlencode "price=$5" "$WEB/org/events" | sed 's#http[^ ]*/##'; }
edit()   { curl -s -b "$TMP/$1" -o /dev/null -w '%{http_code}' --data-urlencode "name=$3" --data-urlencode "startsAt=$(date_in 30)" \
    --data-urlencode "venue=Bar do Fluxo" --data-urlencode "capacity=$4" --data-urlencode "price=$5" "$WEB/org/events/$2"; }
publish(){ curl -s -b "$TMP/$1" -o /dev/null -w '%{http_code}' -X POST "$WEB/org/events/$2/publish"; }
cancel() { curl -s -b "$TMP/$1" -o /dev/null -w '%{http_code}' -X POST "$WEB/org/events/$2/cancel"; }
checkin(){ curl -s -b "$TMP/$1" --data-urlencode "code=$3" "$WEB/org/events/$2/checkin" | grep -o '<p class="checkin-result">[^<]*' | sed 's/.*>//'; }
panel()  { get a "/org/events/$1" | grep -oE '(Confirmados|Pendentes|Check-ins|Vagas disponíveis|Receita|Estornados): [^<]*' | tr '\n' ';'; }
events() { curl -s -H "X-Api-Key: $KEY" "$API/api/partner/events"; }
buy_api(){ curl -s -X POST "$API/api/partner/events/$1/purchases" -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
    -d "{\"buyerEmail\":\"$2\",\"cardNumber\":\"$3\"}" -w '\n%{http_code}'; }
ticket() { curl -s -H "X-Api-Key: $KEY" "$API/api/partner/tickets/$1"; }
card_of(){ get "$1" / | tr '\n' ' ' | grep -o "data-event-id=\"$2\".*" | sed 's#</article>.*##'; }
my_row() { get "$1" /my-tickets | tr '\n' ' ' | grep -oE "<tr><td>$2</td><td>[^<]*</td><td class=\"status\">[^<]*</td><td><code>[^<]*</code>"; }

SUF=$(date +%H%M%S)
step "Contas da seed"
eq "login organizador A" "$(login a organizador.a@catraca.dev $PASS)" 303
eq "login organizador B" "$(login b organizador.b@catraca.dev $PASS)" 303
eq "login participante da seed" "$(login s participante@catraca.dev $PASS)" 303

step "2. E1 em rascunho fica fora da vitrine e da API"
read -r st E1 <<<"$(create a "E1 Fluxo $SUF" 30 2 100,00)"
eq "E1 criado" "$st" 303
hasnt "vitrine deslogada sem E1" "$(curl -s "$WEB/")" "E1 Fluxo $SUF"
eq "listagem da API sem E1" "$(events | listed "$E1" id)" ausente

step "3. Data de ontem é rejeitada"
read -r st _ <<<"$(create a "Ontem $SUF" -1 2 100)"
eq "criação com data passada" "$st" 422

step "4. Publicar E1"
eq "publicar E1" "$(publish a "$E1")" 303
has "vitrine mostra E1" "$(curl -s "$WEB/")" "E1 Fluxo $SUF"
eq "API: availableSeats e priceCents de E1" "$(events | listed "$E1" availableSeats,priceCents)" "2 10000"

step "5. Participante novo compra E1 na vitrine (0001)"
curl -s -c "$TMP/p" -o /dev/null --data-urlencode "name=Pessoa Fluxo" --data-urlencode "email=fluxo$SUF@example.com" --data-urlencode "password=segredo1" "$WEB/signup"
eq "compra na vitrine" "$(curl -s -b "$TMP/p" -o /dev/null -w '%{http_code}' --data-urlencode cardNumber=4000000000000001 "$WEB/events/$E1/buy")" 303
has "Meus ingressos: pendente" "$(my_row p "E1 Fluxo $SUF")" pendente
sleep 5
ROW=$(my_row p "E1 Fluxo $SUF")
has "Meus ingressos: confirmado em até 5 s" "$ROW" confirmado
C1=$(printf '%s' "$ROW" | grep -oE '<code>[A-Z0-9]{8}</code>' | sed 's/<[^>]*>//g')
eq "código C1 tem 8 caracteres" "${#C1}" 8

step "6. Compra de E1 pela API com 0004"
R=$(buy_api "$E1" t2@example.com 4000000000000004); T6S=$(date +%s)
eq "status HTTP" "$(printf '%s' "$R" | tail -1)" 202
eq "status pending" "$(printf '%s' "$R" | head -1 | json status)" pending
T2=$(printf '%s' "$R" | head -1 | json ticketId); C2=$(printf '%s' "$R" | head -1 | json code)
eq "availableSeats de E1" "$(events | listed "$E1" availableSeats)" 0

step "7. Esgotado antes de 30 s"
R=$(buy_api "$E1" t3@example.com 4000000000000001)
eq "API 409" "$(printf '%s' "$R" | tail -1)" 409
eq "API sold_out" "$(printf '%s' "$R" | head -1 | json error)" sold_out
has "vitrine: Ingressos esgotados para o participante" "$(card_of p "$E1")" "Ingressos esgotados"
[ $(( $(date +%s) - T6S )) -lt 30 ] && ok "dentro de 30 s" || bad "passos 6–7 demoraram" "$(( $(date +%s) - T6S ))s"

step "8. 45 s depois do passo 6: T2 declined e vaga de volta"
wait_until $((T6S + 45))
eq "T2 declined" "$(ticket "$T2" | json status)" declined
eq "availableSeats de E1" "$(events | listed "$E1" availableSeats)" 1
R=$(buy_api "$E1" t3@example.com 4000000000000001); T3=$(printf '%s' "$R" | head -1 | json ticketId)
eq "compra T3" "$(printf '%s' "$R" | tail -1)" 202
sleep 5
eq "T3 confirmed em até 5 s" "$(ticket "$T3" | json status)" confirmed

step "9. Lotação e preço"
eq "reduzir lotação para 1 é rejeitado" "$(edit a "$E1" "E1 Fluxo $SUF" 1 100)" 422
eq "preço 150 e lotação 3 aceitos" "$(edit a "$E1" "E1 Fluxo $SUF" 3 150,00)" 303
R=$(buy_api "$E1" t4@example.com 4000000000000001); T4=$(printf '%s' "$R" | head -1 | json ticketId)
eq "compra T4" "$(printf '%s' "$R" | tail -1)" 202
sleep 5
eq "T4 confirmed" "$(ticket "$T4" | json status)" confirmed
eq "painel de E1" "$(panel "$E1")" "Confirmados: 3;Pendentes: 0;Check-ins: 0;Vagas disponíveis: 0;Receita: R\$ 350,00;Estornados: 0;"

step "10. Check-in em E1"
eq "C1" "$(checkin a "$E1" "$C1")" "Entrada liberada"
eq "C1 de novo" "$(checkin a "$E1" "$C1")" "Ingresso já utilizado"
eq "C2 (recusado)" "$(checkin a "$E1" "$C2")" "Ingresso não confirmado"
eq "ZZZZZZZZ" "$(checkin a "$E1" ZZZZZZZZ)" "Ingresso inválido para este evento"
has "painel: Check-ins 1" "$(panel "$E1")" "Check-ins: 1"

step "11. Isolamento entre organizadores, participante e visitante"
hasnt "lista de B sem E1" "$(get b /org)" "E1 Fluxo $SUF"
PB=$(get b "/org/events/$E1")
hasnt "B no endereço de E1: sem nome" "$PB" "E1 Fluxo $SUF"
hasnt "B no endereço de E1: sem painel" "$PB" "Confirmados"
hasnt "B no endereço de E1: sem códigos" "$PB" "$C1"
read -r st E2 <<<"$(create b "E2 Fluxo $SUF" 30 1 20,00)"
eq "B cria E2" "$st" 303
eq "B publica E2" "$(publish b "$E2")" 303
eq "E2 na listagem da API" "$(events | listed "$E2" priceCents)" 2000
R=$(buy_api "$E2" c3@example.com 4000000000000001); C3=$(printf '%s' "$R" | head -1 | json code)
eq "compra de E2" "$(printf '%s' "$R" | tail -1)" 202
hasnt "participante da seed no endereço de E1" "$(get s "/org/events/$E1")" "E1 Fluxo $SUF"
hasnt "visitante no endereço de E1" "$(curl -s -L "$WEB/org/events/$E1")" "E1 Fluxo $SUF"
sleep 5
eq "C3 no check-in de E1" "$(checkin a "$E1" "$C3")" "Ingresso inválido para este evento"

step "12. E3: compra lenta (0003) e rápida (0001), depois cancelamento"
read -r st E3 <<<"$(create a "E3 Fluxo $SUF" 30 5 50,00)"; publish a "$E3" >/dev/null
R=$(buy_api "$E3" t5@example.com 4000000000000003); T5S=$(date +%s); T5=$(printf '%s' "$R" | head -1 | json ticketId)
R=$(buy_api "$E3" t6@example.com 4000000000000001); T6=$(printf '%s' "$R" | head -1 | json ticketId); C6=$(printf '%s' "$R" | head -1 | json code)
sleep 5
eq "T6 confirmed" "$(ticket "$T6" | json status)" confirmed
eq "T5 ainda pending" "$(ticket "$T5" | json status)" pending
eq "cancelar E3 (antes de 30 s de T5)" "$(cancel a "$E3")" 303
[ $(( $(date +%s) - T5S )) -lt 30 ] && ok "cancelado antes de 30 s" || bad "cancelamento tardio" "$(( $(date +%s) - T5S ))s"

step "13. E3 cancelado"
hasnt "vitrine sem E3" "$(curl -s "$WEB/")" "E3 Fluxo $SUF"
eq "API sem E3" "$(events | listed "$E3" id)" ausente
R=$(buy_api "$E3" x@example.com 4000000000000001)
eq "compra de E3: 404" "$(printf '%s' "$R" | tail -1)" 404
eq "compra de E3: event_not_available" "$(printf '%s' "$R" | head -1 | json error)" event_not_available
sleep 2
eq "T6 refunded" "$(ticket "$T6" | json status)" refunded
eq "T5 cancelled" "$(ticket "$T5" | json status)" cancelled
hasnt "gestão de E3 sem edição" "$(get a "/org/events/$E3")" "Salvar alterações"
eq "POST de edição de E3 recusado" "$(edit a "$E3" "E3 editado" 5 50)" 409

step "14. 45 s depois de T5"
wait_until $((T5S + 45))
eq "T5 continua cancelled" "$(ticket "$T5" | json status)" cancelled
R=$(checkin a "$E3" "$C6"); if [ -z "$R" ]; then has "aviso no lugar do campo" "$(get a "/org/events/$E3")" "Evento cancelado"; else eq "C6 no check-in de E3" "$R" "Evento cancelado"; fi
eq "painel de E3" "$(panel "$E3")" "Confirmados: 0;Pendentes: 0;Check-ins: 0;Vagas disponíveis: 0;Receita: R\$ 0,00;Estornados: 1;"

step "15. Rajadas de 30 compras simultâneas (E4, E5)"
for n in 4 5; do
  read -r st EV <<<"$(create a "E$n Fluxo $SUF" 30 5 10,00)"; publish a "$EV" >/dev/null
  OUT=$(seq 30 | xargs -P 30 -I{} curl -s -o /dev/null -w "%{http_code}\n" -X POST "$API/api/partner/events/$EV/purchases" \
    -H "X-Api-Key: $KEY" -H "Content-Type: application/json" -d '{"buyerEmail":"carga{}@example.com","cardNumber":"4000000000000001"}' | sort | uniq -c | awk '{printf "%s %s;", $1, $2}')
  eq "E$n: 5×202 e 25×409" "$OUT" "5 202;25 409;"
  sleep 7
  P=$(panel "$EV"); has "E$n painel Confirmados 5" "$P" "Confirmados: 5"; has "E$n painel Vagas 0" "$P" "Vagas disponíveis: 0"
done

step "16. Autenticação e erros da API"
for path in "events" "events/$E1/purchases" "tickets/$T2"; do
  m=GET; [ "$path" = "events/$E1/purchases" ] && m=POST
  eq "$m /$path sem chave" "$(curl -s -X $m -w ' %{http_code}' "$API/api/partner/$path")" '{"error":"unauthorized"} 401'
  eq "$m /$path chave errada" "$(curl -s -X $m -H 'X-Api-Key: errada' -w ' %{http_code}' "$API/api/partner/$path")" '{"error":"unauthorized"} 401'
done
R=$(buy_api "$E1" x@example.com 123)
eq "cartão 123" "$(printf '%s' "$R" | tr '\n' ' ')" '{"error":"invalid_request"} 422'
eq "ticket inexistente" "$(curl -s -H "X-Api-Key: $KEY" -w ' %{http_code}' "$API/api/partner/tickets/tkt_nao_existe")" '{"error":"ticket_not_found"} 404'

printf '\n'
if [ "$FAILS" -eq 0 ]; then printf '\033[32mFLUXO: OK\033[0m (%ss)\n' "$(( $(date +%s) - T0 ))"; else printf '\033[31mFLUXO: %d falha(s)\033[0m\n' "$FAILS"; fi
exit "$FAILS"
