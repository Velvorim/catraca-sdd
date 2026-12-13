# F03 — Compra e gateway · Spec

Wave 3. Complexidade: complexa (concorrência + assíncrono). Consome F01 (sessão, `tx`, `requireRole`,
`page`, `newId`/`newCode`) e F02 (`seats`, `formatStartsAt`, status do evento).

## Decisões técnicas

### Serviço único de compra (`src/purchase.js`)

`purchase(eventId, {buyerEmail, cardNumber, userId = null})` é o **único** caminho que cria ingresso;
a vitrine (F03) e a API (F04) o chamam. Retorna `{ticket}` ou `{error}` com
`invalid_request | event_not_available | sold_out`, nessa ordem de verificação.

1. `validatePurchase({buyerEmail, cardNumber})`: e-mail `^[^\s@]+@[^\s@]+\.[^\s@]+$`, cartão `^\d{16}$`.
   Falha → `invalid_request` sem tocar no banco.
2. Em `tx`: `SELECT * FROM events WHERE id=$1 FOR UPDATE`. Ausente ou `status <> 'published'` →
   `event_not_available`.
3. Ainda com o lock: `seats(client, event)`; `available <= 0` → `sold_out`.
4. `INSERT` do ingresso `pending` com `price_cents = event.price_cents` (preço vigente, R03/R12),
   `card_last4`, `code = newCode()` (único por constraint; colisão → nova tentativa, até 5).
5. COMMIT; dispara `settle(ticket, cardNumber)` **sem `await`** e retorna (R06: responde sem esperar).

**R07 sob concorrência:** o `FOR UPDATE` na linha do evento serializa todas as compras do mesmo evento
(e a edição de lotação de F02, e o cancelamento de F06). Entre ler as vagas e inserir, nenhuma outra
transação do mesmo evento avança, então ocupadas ≤ lotação sempre. Eventos diferentes não se bloqueiam.
O número completo do cartão nunca é gravado; só os 4 últimos dígitos.

### Gateway simulado (`src/gateway.js`)

`charge(cardNumber)` → `Promise<'approved'|'declined'>` resolvida após um atraso aleatório:

| Final | Resultado | Atraso |
|---|---|---|
| 0001 | approved | 2–4,5 s |
| 0002 | declined | 2–4,5 s |
| 0003 | approved | 30–40 s |
| 0004 | declined | 30–40 s |
| outro | declined | 2–4,5 s |

As respostas rápidas usam 2–4,5 s, dentro da faixa de 2–5 s do brief, para que o critério "confirmado em
até 5 s" tenha folga para o tempo de rede e de banco (a auditoria observou uma confirmação em exatos 5 s
com o sorteio em 2–5 s).

Atraso × `GATEWAY_DELAY_SCALE` (padrão 1; testes usam 0.01). É o único ponto de troca por um gateway
real (fora de escopo).

### Aplicação da resposta (`settle`)

`UPDATE tickets SET status=$2, resolved_at=now() WHERE id=$1 AND status='pending'`. A condição
`status='pending'` é o que garante R11: se F06 já moveu o ingresso para `cancelled`, a resposta tardia
não muda nada. Recusa → `declined`, que deixa de contar como ocupada, liberando a vaga (R08).

**Recuperação no boot:** `server.js` chama `resumePending()`, que reenvia ao gateway os ingressos ainda
`pending` (com `card_last4`), para que um restart não deixe compras pendentes para sempre.

### Vitrine e "Meus ingressos" (`src/storefront.js`)

| Rota | Descrição | Respostas |
|---|---|---|
| `GET /` | eventos `published` futuros e passados não cancelados, ordem por data: nome, data, local, preço, "Vagas disponíveis: N"; com vaga e participante logado, formulário `cardNumber` + "Comprar"; sem vaga, o texto **Ingressos esgotados** no lugar do formulário; visitante vê "Entre para comprar" | 200 |
| `POST /events/:id/buy` | `cardNumber` (participante) | 303 `/my-tickets`; 409 com **Ingressos esgotados**; 422 "O número do cartão deve ter 16 dígitos"; 404 "Evento indisponível"; visitante 303 `/login`; organizador 403 |
| `GET /my-tickets` | tabela: evento, data, status (rótulo), código | 200; visitante 303 `/login` |

Rótulos: `pending` pendente, `confirmed` confirmado, `declined` recusado, `cancelled` cancelado,
`refunded` estornado. O e-mail do comprador na vitrine é o da conta.

## Testes

`tests/f03-purchase.test.js` (atraso × 0.01): compra nasce pendente e confirma; 0002 recusa e libera a
vaga; 0004 recusa; pendente ocupa vaga; esgotado na vitrine (texto e 409); cartão inválido não cria
ingresso; 30 compras simultâneas em lotação 5 → exatamente 5 sucessos, repetido em 3 eventos;
"Meus ingressos" isolado por participante; `settle` não altera ingresso que não está pendente.
