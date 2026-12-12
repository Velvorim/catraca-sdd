import { Router } from 'express';
import { pool, q, tx } from './db.js';
import { newId } from './ids.js';
import { page, send, esc, brl, dateBR } from './views.js';

export const STATUS_EVENT = { draft: 'Rascunho', published: 'Publicado', cancelled: 'Cancelado' };

// Datas do formulário (datetime-local) são interpretadas em America/Sao_Paulo, UTC-03:00 fixo.
const OFFSET_MS = 3 * 3600e3;
export const parseLocal = (s) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) ? new Date(`${s}:00-03:00`) : null);
const toLocalInput = (d) => new Date(new Date(d).getTime() - OFFSET_MS).toISOString().slice(0, 16);
export const formatStartsAt = (d) => `${new Date(new Date(d).getTime() - OFFSET_MS).toISOString().slice(0, 19)}-03:00`;

export function parsePrice(s) {
  const m = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(String(s ?? '').trim());
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0')) : NaN;
}

// R01: valida o formulário; devolve {error} ou {values}.
export function parseEventForm(body) {
  const name = String(body.name ?? '').trim();
  const venue = String(body.venue ?? '').trim();
  const startsAt = parseLocal(String(body.startsAt ?? ''));
  const capacity = /^\d+$/.test(String(body.capacity ?? '').trim()) ? Number(body.capacity) : NaN;
  const priceCents = parsePrice(body.price);
  const error = !name ? 'Nome é obrigatório'
    : !venue ? 'Local é obrigatório'
    : !startsAt || Number.isNaN(startsAt.getTime()) ? 'Data de início inválida'
    : startsAt.getTime() <= Date.now() ? 'A data de início precisa estar no futuro'
    : !Number.isInteger(capacity) || capacity < 1 ? 'Lotação deve ser um inteiro maior ou igual a 1'
    : !(priceCents > 0) ? 'Preço deve ser maior que zero'
    : null;
  return error ? { error } : { values: { name, venue, startsAt, capacity, priceCents } };
}

// R05: ocupadas = pendentes + confirmados; disponíveis = lotação - ocupadas (0 se cancelado).
export async function seats(client, event) {
  const { rows } = await client.query(
    "SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')",
    [event.id]
  );
  const occupied = rows[0].n;
  return { occupied, available: event.status === 'cancelled' ? 0 : Math.max(0, event.capacity - occupied) };
}

// R13: o escopo do dono está no SQL; evento de outro organizador = inexistente.
export async function getOwnedEvent(organizerId, eventId) {
  const { rows } = await q('SELECT * FROM events WHERE id = $1 AND organizer_id = $2', [eventId, organizerId]);
  return rows[0] || null;
}

// Gancho: F05/F06 registram blocos da página de gestão sem editar este template.
// Cada item: async ({ req, event }) => html
export const manageSections = [];

const notFound = (req, res) => send(res, 404, page(req, 'Evento não encontrado', '<p>Evento não encontrado.</p>'));

function eventForm(action, v = {}, button) {
  return `<form method="post" action="${action}">
  <label>Nome <input name="name" value="${esc(v.name)}" required></label><br>
  <label>Data e hora de início <input name="startsAt" type="datetime-local" value="${esc(v.startsAt)}" required></label><br>
  <label>Local <input name="venue" value="${esc(v.venue)}" required></label><br>
  <label>Lotação <input name="capacity" type="number" min="1" step="1" value="${esc(v.capacity)}" required></label><br>
  <label>Preço (R$) <input name="price" inputmode="decimal" value="${esc(v.price)}" required></label><br>
  <button>${button}</button>
</form>`;
}

const formValues = (e) => ({
  name: e.name, venue: e.venue, startsAt: toLocalInput(e.starts_at),
  capacity: e.capacity, price: (e.price_cents / 100).toFixed(2).replace('.', ','),
});

export async function renderManage(req, res, event, { status = 200, message = '', error = '', form } = {}) {
  const s = await seats(pool, event);
  const editable = event.status !== 'cancelled';
  const sections = [];
  for (const fn of manageSections) sections.push(await fn({ req, event }));
  const body = `<div data-event-id="${esc(event.id)}">
${message ? `<p class="message">${esc(message)}</p>` : ''}${error ? `<p class="error">${esc(error)}</p>` : ''}
<p>Status: <strong>${STATUS_EVENT[event.status]}</strong></p>
<p>Início: ${dateBR(event.starts_at)} · Local: ${esc(event.venue)}</p>
<p>Lotação: ${event.capacity} · Preço: ${brl(event.price_cents)} · Vagas ocupadas: ${s.occupied}</p>
<p>Endereço desta página: <code>/org/events/${esc(event.id)}</code></p>
${event.status === 'draft' ? `<form method="post" action="/org/events/${esc(event.id)}/publish"><button>Publicar</button></form>` : ''}
${editable ? `<h2>Editar evento</h2>${eventForm(`/org/events/${esc(event.id)}`, form ?? formValues(event), 'Salvar alterações')}` : '<p>Evento cancelado: não pode ser editado nem republicado.</p>'}
${sections.join('\n')}
</div><p><a href="/org">Voltar aos meus eventos</a></p>`;
  send(res, status, page(req, event.name, body));
}

export const eventsRouter = Router();

eventsRouter.get('/', async (req, res) => {
  const { rows } = await q('SELECT * FROM events WHERE organizer_id = $1 ORDER BY starts_at', [req.user.id]);
  const items = rows.map((e) =>
    `<li><a href="/org/events/${esc(e.id)}">${esc(e.name)}</a> — ${dateBR(e.starts_at)} — ${STATUS_EVENT[e.status]}</li>`).join('');
  send(res, 200, page(req, 'Meus eventos', `<p><a href="/org/events/new">Criar evento</a></p><ul>${items || '<li>Nenhum evento ainda.</li>'}</ul>`));
});

eventsRouter.get('/events/new', (req, res) =>
  send(res, 200, page(req, 'Criar evento', eventForm('/org/events', {}, 'Criar rascunho'))));

eventsRouter.post('/events', async (req, res) => {
  const { error, values } = parseEventForm(req.body);
  if (error) {
    return send(res, 422, page(req, 'Criar evento', `<p class="error">${esc(error)}</p>${eventForm('/org/events', req.body, 'Criar rascunho')}`));
  }
  const id = newId('evt');
  await q(
    `INSERT INTO events (id, organizer_id, name, starts_at, venue, capacity, price_cents) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, req.user.id, values.name, values.startsAt, values.venue, values.capacity, values.priceCents]
  );
  res.redirect(303, `/org/events/${id}`);
});

eventsRouter.get('/events/:id', async (req, res) => {
  const event = await getOwnedEvent(req.user.id, req.params.id);
  if (!event) return notFound(req, res);
  await renderManage(req, res, event);
});

// Edição: lock na linha do evento (o mesmo da compra) para checar lotação vs. ocupadas sem corrida (R03).
eventsRouter.post('/events/:id', async (req, res) => {
  const result = await tx(async (c) => {
    const { rows } = await c.query('SELECT * FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE', [req.params.id, req.user.id]);
    const event = rows[0];
    if (!event) return { notFound: true };
    if (event.status === 'cancelled') return { event, status: 409, error: 'Evento cancelado não pode ser editado' };
    const { error, values } = parseEventForm(req.body);
    if (error) return { event, status: 422, error };
    const { occupied } = await seats(c, event);
    if (values.capacity < occupied) return { event, status: 422, error: `A lotação não pode ser menor que as vagas ocupadas (${occupied})` };
    await c.query(
      'UPDATE events SET name = $2, starts_at = $3, venue = $4, capacity = $5, price_cents = $6 WHERE id = $1',
      [event.id, values.name, values.startsAt, values.venue, values.capacity, values.priceCents]
    );
    return { ok: true, event };
  });
  if (result.notFound) return notFound(req, res);
  if (result.ok) return res.redirect(303, `/org/events/${result.event.id}`);
  await renderManage(req, res, result.event, { status: result.status, error: result.error, form: result.status === 422 ? req.body : undefined });
});

eventsRouter.post('/events/:id/publish', async (req, res) => {
  const event = await getOwnedEvent(req.user.id, req.params.id);
  if (!event) return notFound(req, res);
  const { rowCount } = await q("UPDATE events SET status = 'published' WHERE id = $1 AND status = 'draft'", [event.id]);
  if (!rowCount) return renderManage(req, res, event, { status: 409, error: 'Só rascunho pode ser publicado' });
  res.redirect(303, `/org/events/${event.id}`);
});
