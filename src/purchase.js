import { q, tx } from './db.js';
import { newId, newCode } from './ids.js';
import { EMAIL_RE } from './auth.js';
import { seats } from './events.js';
import { charge } from './gateway.js';

export const STATUS_LABEL = {
  pending: 'pendente', confirmed: 'confirmado', declined: 'recusado', cancelled: 'cancelado', refunded: 'estornado',
};

export const validatePurchase = ({ buyerEmail, cardNumber } = {}) =>
  typeof buyerEmail === 'string' && EMAIL_RE.test(buyerEmail) && typeof cardNumber === 'string' && /^\d{16}$/.test(cardNumber);

// Única porta de criação de ingresso (vitrine e API). Ordem dos erros: invalid_request → event_not_available → sold_out.
export async function purchase(eventId, { buyerEmail, cardNumber, userId = null }) {
  if (!validatePurchase({ buyerEmail, cardNumber })) return { error: 'invalid_request' };
  const result = await tx(async (c) => {
    // R07: o lock na linha do evento serializa compras, edição de lotação e cancelamento do mesmo evento.
    const { rows } = await c.query('SELECT * FROM events WHERE id = $1 FOR UPDATE', [eventId]);
    const event = rows[0];
    if (!event || event.status !== 'published') return { error: 'event_not_available' };
    if ((await seats(c, event)).available <= 0) return { error: 'sold_out' };
    for (let attempt = 0; ; attempt++) {
      try {
        await c.query('SAVEPOINT code_try');
        const ins = await c.query(
          `INSERT INTO tickets (id, event_id, user_id, buyer_email, code, status, price_cents, card_last4)
           VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7) RETURNING *`,
          [newId('tkt'), event.id, userId, buyerEmail, newCode(), event.price_cents, cardNumber.slice(-4)]
        );
        return { ticket: ins.rows[0] };
      } catch (err) {
        if (err.code !== '23505' || attempt >= 4) throw err; // colisão de código: tenta outro
        await c.query('ROLLBACK TO SAVEPOINT code_try');
      }
    }
  });
  if (result.ticket) dispatch(result.ticket.id, cardNumber); // R06: responde sem esperar o gateway
  return result;
}

// R08/R11: a resposta do gateway só vale para ingresso ainda pendente.
export async function settle(ticketId, gatewayResult) {
  const status = gatewayResult === 'approved' ? 'confirmed' : 'declined';
  const { rowCount } = await q(
    "UPDATE tickets SET status = $2, resolved_at = now() WHERE id = $1 AND status = 'pending'",
    [ticketId, status]
  );
  return rowCount === 1;
}

function dispatch(ticketId, cardNumber) {
  charge(cardNumber)
    .then((r) => settle(ticketId, r))
    .catch((err) => console.error('gateway: falha ao aplicar resposta', ticketId, err.message));
}

// Depois de um restart, reenvia ao gateway as compras que ficaram pendentes.
export async function resumePending() {
  const { rows } = await q("SELECT id, card_last4 FROM tickets WHERE status = 'pending'");
  for (const t of rows) dispatch(t.id, `000000000000${t.card_last4 ?? '0000'}`);
  return rows.length;
}
