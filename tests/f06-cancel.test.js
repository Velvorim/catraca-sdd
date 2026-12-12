import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, client, loggedIn, ORG_A, ORG_B, PARTICIPANT, localDate, uniq, waitFor, sleep, pool } from './helpers.js';
import { purchase } from '../src/purchase.js';
import { seats } from '../src/events.js';

let app, org;
before(async () => {
  app = await startApp();
  org = await loggedIn(app.base, ORG_A);
});
after(async () => { await app.close(); await pool.end(); });

const form = (name, capacity = '5') => ({ name, startsAt: localDate(30), venue: 'Porão', capacity, price: '50' });

async function newEvent({ publish = true } = {}) {
  const name = uniq('Show ');
  const r = await org.post('/org/events', { form: form(name) });
  const id = r.location.split('/').pop();
  if (publish) await org.post(`/org/events/${id}/publish`);
  return { id, name };
}

const ticketStatus = async (id) => (await pool.query('SELECT status FROM tickets WHERE id = $1', [id])).rows[0].status;
const eventRow = async (id) => (await pool.query('SELECT * FROM events WHERE id = $1', [id])).rows[0];

test('cancelar: confirmado → refunded, pendente lento → cancelled e continua depois do gateway (R11, CF-12)', async () => {
  const ev = await newEvent();
  const fast = await purchase(ev.id, { buyerEmail: 'a@example.com', cardNumber: '4000000000000001' });
  const slow = await purchase(ev.id, { buyerEmail: 'b@example.com', cardNumber: '4000000000000003' });
  await waitFor(async () => (await ticketStatus(fast.ticket.id)) === 'confirmed');
  assert.equal(await ticketStatus(slow.ticket.id), 'pending');

  const page = await org.get(`/org/events/${ev.id}`);
  assert.match(page.text, new RegExp(`action="/org/events/${ev.id}/cancel"[^]*Cancelar evento`));

  const r = await org.post(`/org/events/${ev.id}/cancel`);
  assert.equal(r.status, 303);
  assert.equal(r.location, `/org/events/${ev.id}`);
  assert.equal((await eventRow(ev.id)).status, 'cancelled');
  assert.equal(await ticketStatus(fast.ticket.id), 'refunded');
  assert.equal(await ticketStatus(slow.ticket.id), 'cancelled');

  await sleep(600); // além do atraso do 0003 (300–400 ms com escala 0.01)
  assert.equal(await ticketStatus(slow.ticket.id), 'cancelled');
  assert.equal(await ticketStatus(fast.ticket.id), 'refunded');
  assert.equal((await seats(pool, await eventRow(ev.id))).available, 0);
});

test('evento cancelado sai da vitrine, não vende e é irreversível (F06-01, F06-02, CF-11)', async () => {
  const ev = await newEvent();
  assert.match((await client(app.base).get('/')).text, new RegExp(ev.name));
  assert.equal((await org.post(`/org/events/${ev.id}/cancel`)).status, 303);

  assert.doesNotMatch((await client(app.base).get('/')).text, new RegExp(ev.name));
  assert.equal((await purchase(ev.id, { buyerEmail: 'c@example.com', cardNumber: '4000000000000001' })).error, 'event_not_available');

  const page = await org.get(`/org/events/${ev.id}`);
  assert.match(page.text, /Evento cancelado/);
  assert.doesNotMatch(page.text, /Cancelar evento|Salvar alterações|>Publicar</);

  assert.equal((await org.post(`/org/events/${ev.id}`, { form: form(ev.name, '10') })).status, 409);
  assert.equal((await org.post(`/org/events/${ev.id}/publish`)).status, 409);
  assert.equal((await org.post(`/org/events/${ev.id}/cancel`)).status, 409);
  const row = await eventRow(ev.id);
  assert.equal(row.status, 'cancelled');
  assert.equal(row.capacity, 5);
});

test('rascunho não pode ser cancelado (409)', async () => {
  const ev = await newEvent({ publish: false });
  assert.doesNotMatch((await org.get(`/org/events/${ev.id}`)).text, /Cancelar evento/);
  const r = await org.post(`/org/events/${ev.id}/cancel`);
  assert.equal(r.status, 409);
  assert.match(r.text, /Só evento publicado pode ser cancelado/);
  assert.equal((await eventRow(ev.id)).status, 'draft');
});

test('B recebe 404 sem dados, participante 403, visitante 303; evento continua publicado (R13, CF-10, CF-11)', async () => {
  const ev = await newEvent();
  const b = await loggedIn(app.base, ORG_B);
  const rb = await b.post(`/org/events/${ev.id}/cancel`);
  assert.equal(rb.status, 404);
  assert.doesNotMatch(rb.text, new RegExp(ev.name));
  assert.equal((await (await loggedIn(app.base, PARTICIPANT)).post(`/org/events/${ev.id}/cancel`)).status, 403);
  const anon = await client(app.base).post(`/org/events/${ev.id}/cancel`);
  assert.equal(anon.status, 303);
  assert.equal(anon.location, '/login');
  assert.equal((await eventRow(ev.id)).status, 'published');
  assert.equal((await org.post(`/org/events/${uniq('evt_')}/cancel`)).status, 404);
});
