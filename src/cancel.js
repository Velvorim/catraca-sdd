import { Router } from 'express';
import { tx } from './db.js';
import { manageSections, renderManage } from './events.js';
import { page, send, esc } from './views.js';

// R11: transação única com o mesmo lock da compra; nenhuma compra fica "no meio" do cancelamento.
// Resposta tardia do gateway é ignorada porque settle() só altera ingresso pendente.
export async function cancelEvent(organizerId, eventId) {
  return tx(async (c) => {
    const { rows } = await c.query('SELECT * FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE', [eventId, organizerId]);
    const event = rows[0];
    if (!event) return { error: 'not_found' };
    if (event.status !== 'published') return { error: 'not_published', event };
    await c.query("UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1", [eventId]);
    await c.query("UPDATE tickets SET status = 'refunded', resolved_at = now() WHERE event_id = $1 AND status = 'confirmed'", [eventId]);
    await c.query("UPDATE tickets SET status = 'cancelled', resolved_at = now() WHERE event_id = $1 AND status = 'pending'", [eventId]);
    return { ok: true };
  });
}

export const cancelRouter = Router();

cancelRouter.post('/events/:id/cancel', async (req, res) => {
  const r = await cancelEvent(req.user.id, req.params.id);
  if (r.error === 'not_found') return send(res, 404, page(req, 'Evento não encontrado', '<p>Evento não encontrado.</p>'));
  if (r.error) return renderManage(req, res, r.event, { status: 409, error: 'Só evento publicado pode ser cancelado' });
  res.redirect(303, `/org/events/${req.params.id}`);
});

manageSections.push(async ({ event }) =>
  event.status === 'published'
    ? `<form method="post" action="/org/events/${esc(event.id)}/cancel"><button>Cancelar evento</button></form>`
    : event.status === 'cancelled' ? '<p class="message"><strong>Evento cancelado</strong></p>' : '');
