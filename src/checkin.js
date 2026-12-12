import { Router } from 'express';
import { pool, q } from './db.js';
import { getOwnedEvent, manageSections, renderManage, seats } from './events.js';
import { page, send, esc, brl } from './views.js';

export const MSG = {
  invalid: 'Ingresso inválido para este evento',
  cancelled: 'Evento cancelado',
  notConfirmed: 'Ingresso não confirmado',
  used: 'Ingresso já utilizado',
  ok: 'Entrada liberada',
};

// R10: primeira situação verdadeira vence (inválido → cancelado → não confirmado → já utilizado → liberada).
export async function checkIn(eventId, code) {
  const norm = String(code ?? '').trim().toUpperCase();
  const { rows } = await q(
    `SELECT t.id, t.status, t.checked_in, e.status AS event_status
     FROM tickets t JOIN events e ON e.id = t.event_id WHERE t.code = $1 AND t.event_id = $2`,
    [norm, eventId]
  );
  const t = rows[0];
  if (!t) return MSG.invalid;
  if (t.event_status === 'cancelled') return MSG.cancelled;
  if (t.status !== 'confirmed') return MSG.notConfirmed;
  if (t.checked_in) return MSG.used;
  // Update condicional: em requisições concorrentes só uma vence; a outra vê "já utilizado".
  const { rowCount } = await q(
    "UPDATE tickets SET checked_in = true WHERE id = $1 AND status = 'confirmed' AND checked_in = false RETURNING id",
    [t.id]
  );
  return rowCount ? MSG.ok : MSG.used;
}

// R12: números do painel numa query; receita = preço gravado em cada compra confirmada (R03).
export async function panel(event) {
  const { rows } = await q(
    `SELECT count(*) FILTER (WHERE status = 'confirmed')::int AS confirmed,
            count(*) FILTER (WHERE status = 'pending')::int AS pending,
            count(*) FILTER (WHERE status = 'confirmed' AND checked_in)::int AS checked_in,
            coalesce(sum(price_cents) FILTER (WHERE status = 'confirmed'), 0)::int AS revenue_cents,
            count(*) FILTER (WHERE status = 'refunded')::int AS refunded
     FROM tickets WHERE event_id = $1`,
    [event.id]
  );
  const { available } = await seats(pool, event);
  return { ...rows[0], available };
}

manageSections.push(async ({ event }) => {
  const p = await panel(event);
  return `<section id="painel"><h2>Painel</h2>
<p>Confirmados: ${p.confirmed}</p>
<p>Pendentes: ${p.pending}</p>
<p>Check-ins: ${p.checked_in}</p>
<p>Vagas disponíveis: ${p.available}</p>
<p>Receita: ${brl(p.revenue_cents)}</p>
<p>Estornados: ${p.refunded}</p>
</section>`;
});

manageSections.push(async ({ req, event }) => `<section id="checkin"><h2>Check-in</h2>
${req.checkinResult ? `<p class="checkin-result">${esc(req.checkinResult)}</p>` : ''}
<form method="post" action="/org/events/${esc(event.id)}/checkin">
  <label>Código do ingresso <input name="code" autocomplete="off" required></label>
  <button>Validar entrada</button>
</form>
</section>`);

// F05: montado sob /org, atrás de requireRole('organizer'); evento alheio = 404 sem dados (R13).
export const checkinRouter = Router();

checkinRouter.post('/events/:id/checkin', async (req, res) => {
  const event = await getOwnedEvent(req.user.id, req.params.id);
  if (!event) return send(res, 404, page(req, 'Evento não encontrado', '<p>Evento não encontrado.</p>'));
  req.checkinResult = await checkIn(event.id, req.body.code);
  await renderManage(req, res, event);
});
