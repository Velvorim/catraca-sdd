# F05 — Check-in e painel · Spec

Wave 4 (paralela com F04 e F06). Complexidade: simples. Consome F01 (`requireRole`), F02
(`getOwnedEvent`, `manageSections`, `renderManage`, `seats`) e F03 (ingressos: `status`, `code`,
`price_cents`, `checked_in`).

## Decisões técnicas

- Módulo `src/checkin.js`: exporta `checkIn(eventId, code)`, `panel(event)` e um router com
  `POST /org/events/:id/checkin`, montado atrás de `requireRole('organizer')`. Registra **duas** seções
  em `manageSections` (painel e formulário de check-in) — não edita o template de F02.
- **Check-in (R10)**, avaliado nesta ordem, primeira situação verdadeira vence:
  1. código (normalizado: `trim().toUpperCase()`) não existe, ou o ingresso é de outro evento →
     **Ingresso inválido para este evento**
  2. evento `cancelled` → **Evento cancelado**
  3. ingresso não `confirmed` → **Ingresso não confirmado**
  4. `checked_in` → **Ingresso já utilizado**
  5. senão → `UPDATE tickets SET checked_in=true WHERE id=$1 AND status='confirmed' AND checked_in=false
     RETURNING id`; se uma requisição concorrente venceu, a resposta é **Ingresso já utilizado**;
     senão **Entrada liberada**.
  O formulário continua disponível em evento cancelado (vale a lista: a 2ª situação responde).
- Resposta do POST: a página de gestão renderizada (200) com a mensagem em
  `<p class="checkin-result">…</p>`, via `renderManage(req, res, event, {message})`.
- **Painel (R12)**, uma query por evento com `count(*) FILTER (…)`:
  Confirmados = `confirmed` (com ou sem check-in); Pendentes = `pending`; Check-ins = `confirmed AND
  checked_in`; Receita = `sum(price_cents)` dos `confirmed` (preço gravado na compra, R03); Estornados =
  `refunded`; Vagas disponíveis = `seats(event).available` (0 se cancelado).
  Exibido como linhas de texto `Confirmados: 3`, `Pendentes: 0`, `Check-ins: 0`, `Vagas disponíveis: 0`,
  `Receita: R$ 350,00`, `Estornados: 0` dentro de `<section id="painel">`.
- Receita formatada em BRL: `R$ 1.234,56`.

## Testes

`tests/f05-checkin.test.js`: as cinco mensagens na ordem de prioridade (incluindo código de outro
evento e evento cancelado), check-in duplo, painel com preço alterado no meio (100 + 100 + 150 =
R$ 350,00), estornado contado à parte, organizador B recebe 404 no POST, participante 403.
