import { Router, json } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { pool, q } from './db.js';
import { seats, formatStartsAt } from './events.js';
import { purchase } from './purchase.js';

const sha = (s) => createHash('sha256').update(String(s)).digest();

// CF-04: só a PARTNER_API_KEY da plataforma autentica; comparação em tempo constante (SHA-256, tamanho fixo).
export function requireApiKey(req, res, next) {
  const expected = process.env.PARTNER_API_KEY;
  const given = req.get('x-api-key');
  if (!expected || !given || !timingSafeEqual(sha(given), sha(expected))) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  next();
}

export const partnerRouter = Router();

// A chave vem antes do parser: 401 tem precedência sobre 422.
partnerRouter.use(requireApiKey);
partnerRouter.use(json());

// R02/R05: só publicados; vagas pela única definição (seats).
// ponytail: uma contagem por evento (N+1); vira uma query agregada se a listagem crescer.
partnerRouter.get('/events', async (_req, res) => {
  const { rows } = await q("SELECT * FROM events WHERE status = 'published' ORDER BY starts_at, id");
  res.json(await Promise.all(rows.map(async (e) => ({
    id: e.id,
    name: e.name,
    startsAt: formatStartsAt(e.starts_at),
    priceCents: e.price_cents,
    availableSeats: (await seats(pool, e)).available,
  }))));
});

const PURCHASE_STATUS = { invalid_request: 422, event_not_available: 404, sold_out: 409 };

// Delega a purchase() (F03): ordem 422 → 404 → 409 e lock do evento ficam lá. Sem vínculo de conta (userId null).
partnerRouter.post('/events/:eventId/purchases', async (req, res) => {
  const { buyerEmail, cardNumber } = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const r = await purchase(req.params.eventId, { buyerEmail, cardNumber, userId: null });
  if (r.error) return res.status(PURCHASE_STATUS[r.error]).json({ error: r.error });
  res.status(202).json({ ticketId: r.ticket.id, code: r.ticket.code, status: r.ticket.status });
});

// Qualquer canal (vitrine ou API).
partnerRouter.get('/tickets/:ticketId', async (req, res) => {
  const { rows } = await q('SELECT id, code, event_id, status, checked_in FROM tickets WHERE id = $1', [req.params.ticketId]);
  const t = rows[0];
  if (!t) return res.status(404).json({ error: 'ticket_not_found' });
  res.json({ ticketId: t.id, code: t.code, eventId: t.event_id, status: t.status, checkedIn: t.checked_in });
});

partnerRouter.use((_req, res) => res.status(404).json({ error: 'not_found' }));
// eslint-disable-next-line no-unused-vars
partnerRouter.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed' || err.status === 400) return res.status(422).json({ error: 'invalid_request' });
  console.error(err);
  res.status(500).json({ error: 'internal_error' });
});
