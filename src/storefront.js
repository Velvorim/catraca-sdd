import { Router } from 'express';
import { pool, q } from './db.js';
import { seats } from './events.js';
import { purchase, STATUS_LABEL } from './purchase.js';
import { page, send, esc, brl, dateBR } from './views.js';

export const storefrontRouter = Router();

const SOLD_OUT = 'Ingressos esgotados';

function buyBlock(req, event, available) {
  if (available <= 0) return `<p class="sold-out"><strong>${SOLD_OUT}</strong></p>`;
  if (!req.user) return `<p><a href="/login">Entre para comprar</a></p>`;
  if (req.user.role !== 'participant') return '';
  return `<form method="post" action="/events/${esc(event.id)}/buy">
  <label>Número do cartão <input name="cardNumber" inputmode="numeric" pattern="\\d{16}" maxlength="16" required></label>
  <button>Comprar</button>
</form>`;
}

// R02: só publicado (e portanto não cancelado) aparece.
storefrontRouter.get('/', async (req, res) => {
  const { rows } = await q("SELECT * FROM events WHERE status = 'published' ORDER BY starts_at, id");
  const cards = [];
  for (const e of rows) {
    const { available } = await seats(pool, e);
    cards.push(`<article class="event" data-event-id="${esc(e.id)}">
<h2>${esc(e.name)}</h2>
<p>${dateBR(e.starts_at)} · ${esc(e.venue)} · ${brl(e.price_cents)}</p>
<p>Vagas disponíveis: ${available}</p>
${buyBlock(req, e, available)}
</article>`);
  }
  send(res, 200, page(req, 'Vitrine', cards.join('\n') || '<p>Nenhum evento à venda no momento.</p>'));
});

const needParticipant = (req, res, next) => {
  if (!req.user) return res.redirect(303, '/login');
  if (req.user.role !== 'participant') return send(res, 403, page(req, 'Acesso restrito', '<p>Só participantes compram pela vitrine.</p>'));
  next();
};

storefrontRouter.post('/events/:id/buy', needParticipant, async (req, res) => {
  const cardNumber = String(req.body.cardNumber ?? '').replace(/\s/g, '');
  const r = await purchase(req.params.id, { buyerEmail: req.user.email, cardNumber, userId: req.user.id });
  if (r.ticket) return res.redirect(303, '/my-tickets');
  const [status, msg] = {
    invalid_request: [422, 'O número do cartão deve ter 16 dígitos'],
    event_not_available: [404, 'Evento indisponível'],
    sold_out: [409, SOLD_OUT],
  }[r.error];
  send(res, status, page(req, 'Compra não realizada', `<p class="error"><strong>${msg}</strong></p><p><a href="/">Voltar à vitrine</a></p>`));
});

storefrontRouter.get('/my-tickets', needParticipant, async (req, res) => {
  const { rows } = await q(
    `SELECT t.code, t.status, t.created_at, e.name, e.starts_at FROM tickets t JOIN events e ON e.id = t.event_id
     WHERE t.user_id = $1 ORDER BY t.created_at DESC`,
    [req.user.id]
  );
  const lines = rows.map((t) =>
    `<tr><td>${esc(t.name)}</td><td>${dateBR(t.starts_at)}</td><td class="status">${STATUS_LABEL[t.status]}</td><td><code>${esc(t.code)}</code></td></tr>`).join('');
  send(res, 200, page(req, 'Meus ingressos', rows.length
    ? `<table><tr><th>Evento</th><th>Data</th><th>Status</th><th>Código</th></tr>${lines}</table><p>Recarregue a página para ver o status atualizado.</p>`
    : '<p>Você ainda não comprou ingressos.</p>'));
});
