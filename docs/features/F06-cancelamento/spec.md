# F06 — Cancelamento de evento · Spec

Wave 4 (paralela com F04 e F05). Complexidade: simples. Consome F01 (`requireRole`), F02
(`getOwnedEvent`, `manageSections`, `renderManage`, status) e F03 (ingressos e a garantia de que `settle`
só altera ingresso `pending`).

## Decisões técnicas

- Módulo `src/cancel.js`: `cancelEvent(organizerId, eventId)` e o router `POST /org/events/:id/cancel`,
  montado atrás de `requireRole('organizer')`. Registra em `manageSections` um bloco com o botão
  "Cancelar evento" (só para `published`) ou o aviso "Evento cancelado" (para `cancelled`).
- **Transação única**, síncrona, muito abaixo dos 10 s de R11:
  ```sql
  SELECT … FROM events WHERE id=$1 AND organizer_id=$2 FOR UPDATE;   -- ausente → 404
  -- status <> 'published' → 409 "Só evento publicado pode ser cancelado"
  UPDATE events  SET status='cancelled', cancelled_at=now() WHERE id=$1;
  UPDATE tickets SET status='refunded',  resolved_at=now() WHERE event_id=$1 AND status='confirmed';
  UPDATE tickets SET status='cancelled', resolved_at=now() WHERE event_id=$1 AND status='pending';
  ```
  O `FOR UPDATE` no evento é o mesmo lock da compra (F03): nenhuma compra fica "no meio" do
  cancelamento. Depois do COMMIT, `purchase` vê `status='cancelled'` → `event_not_available`.
- **Resposta tardia do gateway (R11):** `settle` de F03 usa `WHERE status='pending'`; o ingresso já está
  `cancelled`, então a resposta é ignorada. F06 não precisa (e não deve) cancelar timers.
- **Irreversível:** F02 já recusa edição/publicação de evento `cancelled` (409); a página de gestão não
  exibe o formulário de edição nem o botão Publicar quando cancelado. A vitrine e a API filtram
  `status='published'`, então o evento sai das duas sem código novo.
- Resposta: 303 para `/org/events/:id`.

## Testes

`tests/f06-cancel.test.js` (atraso × 0.01, com um cartão lento): confirmado → refunded, pendente →
cancelled e continua cancelled depois do atraso do gateway, evento fora da vitrine e da API, compra 404,
edição e publicação recusadas, cancelar duas vezes → 409, B não cancela evento de A (404), participante
403, vagas disponíveis 0.
