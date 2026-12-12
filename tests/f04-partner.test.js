import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, client, loggedIn, ORG_A, localDate, uniq, waitFor, pool } from './helpers.js';

const KEY = process.env.PARTNER_API_KEY;
const H = { 'x-api-key': KEY };

let app, org, api;
before(async () => {
  assert.ok(KEY, 'PARTNER_API_KEY precisa estar definida nos gates');
  app = await startApp();
  org = await loggedIn(app.base, ORG_A);
  api = client(app.base);
});
after(async () => { await app.close(); await pool.end(); });

async function newEvent({ capacity = 2, price = '100', publish = true } = {}) {
  const name = uniq('Api ');
  const r = await org.post('/org/events', { form: { name, startsAt: localDate(30), venue: 'Porão', capacity: String(capacity), price } });
  const id = r.location.split('/').pop();
  if (publish) await org.post(`/org/events/${id}/publish`);
  return { id, name };
}

const buy = (eventId, body, headers = H) => api.post(`/api/partner/events/${eventId}/purchases`, { json: body, headers });
const listing = async () => (await api.get('/api/partner/events', { headers: H })).json();
const inList = async (id) => (await listing()).find((e) => e.id === id);
const ticket = async (id) => (await api.get(`/api/partner/tickets/${id}`, { headers: H })).json();

test('401 nas três rotas sem chave e com chave errada (F04-02, CF-04)', async () => {
  const ev = await newEvent();
  const calls = [
    (h) => api.get('/api/partner/events', { headers: h }),
    (h) => buy(ev.id, { buyerEmail: 'a@example.com', cardNumber: '4000000000000001' }, h),
    (h) => buy(ev.id, 'não-json', h), // 401 vem antes do parser
    (h) => api.get('/api/partner/tickets/x', { headers: h }),
  ];
  for (const h of [{}, { 'x-api-key': 'errada' }, { 'x-api-key': '' }]) {
    for (const call of calls) {
      const r = await call(h);
      assert.equal(r.status, 401);
      assert.equal(r.text, '{"error":"unauthorized"}');
    }
  }
  assert.equal((await api.get('/api/partner/events', { headers: H })).status, 200);
});

test('rascunho fora da listagem e compra 404; publicado aparece com formato exato (CF-05, F04-01)', async () => {
  const ev = await newEvent({ publish: false });
  assert.equal(await inList(ev.id), undefined);
  const r = await buy(ev.id, { buyerEmail: 'a@example.com', cardNumber: '4000000000000001' });
  assert.equal(r.status, 404);
  assert.equal(r.text, '{"error":"event_not_available"}');

  await org.post(`/org/events/${ev.id}/publish`);
  const e = await inList(ev.id);
  assert.deepEqual(Object.keys(e).sort(), ['availableSeats', 'id', 'name', 'priceCents', 'startsAt']);
  assert.equal(e.name, ev.name);
  assert.equal(e.priceCents, 10000);
  assert.equal(e.availableSeats, 2);
  assert.match(e.startsAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-03:00$/);
});

test('compra 202 pendente, ocupa vaga, consulta e resolução pelo gateway (F04-01, CF-06)', async () => {
  const ev = await newEvent();
  const r = await buy(ev.id, { buyerEmail: 't2@example.com', cardNumber: '4000000000000004' });
  assert.equal(r.status, 202);
  const body = r.json();
  assert.deepEqual(Object.keys(body).sort(), ['code', 'status', 'ticketId']);
  assert.equal(body.status, 'pending');
  assert.equal((await inList(ev.id)).availableSeats, 1);

  const t = await ticket(body.ticketId);
  assert.deepEqual(Object.keys(t).sort(), ['checkedIn', 'code', 'eventId', 'status', 'ticketId']);
  assert.deepEqual(t, { ticketId: body.ticketId, code: body.code, eventId: ev.id, status: 'pending', checkedIn: false });

  const ok = (await buy(ev.id, { buyerEmail: 'x@example.com', cardNumber: '4000000000000001' })).json();
  const sold = await buy(ev.id, { buyerEmail: 'y@example.com', cardNumber: '4000000000000001' });
  assert.equal(sold.status, 409);
  assert.equal(sold.text, '{"error":"sold_out"}');
  await waitFor(async () => (await ticket(ok.ticketId)).status === 'confirmed');
  await waitFor(async () => (await ticket(body.ticketId)).status === 'declined');
  assert.equal((await inList(ev.id)).availableSeats, 1);

  const { rows } = await pool.query('SELECT user_id FROM tickets WHERE id = $1', [body.ticketId]);
  assert.equal(rows[0].user_id, null);
});

test('ordem dos erros 422 → 404 → 409 e corpos inválidos (F04-03)', async () => {
  const ev = await newEvent({ capacity: 1 });
  assert.equal((await buy(ev.id, { buyerEmail: 'a@example.com', cardNumber: '4000000000000003' })).status, 202);
  const cases = [
    [ev.id, { buyerEmail: 'x@example.com', cardNumber: '123' }, 422, 'invalid_request'],
    ['evt_inexistente', { buyerEmail: 'x@example.com', cardNumber: '123' }, 422, 'invalid_request'],
    ['evt_inexistente', { buyerEmail: 'x@example.com', cardNumber: '4000000000000001' }, 404, 'event_not_available'],
    [ev.id, { buyerEmail: 'x@example.com', cardNumber: '4000000000000001' }, 409, 'sold_out'],
    [ev.id, {}, 422, 'invalid_request'],
    [ev.id, 'não-json', 422, 'invalid_request'],
    [ev.id, '{"buyerEmail":', 422, 'invalid_request'],
    [ev.id, '"texto"', 422, 'invalid_request'],
    [ev.id, [], 422, 'invalid_request'],
    [ev.id, { buyerEmail: 'sem-arroba', cardNumber: '4000000000000001' }, 422, 'invalid_request'],
    [ev.id, { buyerEmail: 'x@example.com', cardNumber: 4000000000000001 }, 422, 'invalid_request'],
  ];
  for (const [id, body, status, error] of cases) {
    const r = await buy(id, body);
    assert.equal(r.status, status, JSON.stringify(body));
    assert.equal(r.text, JSON.stringify({ error }));
  }
  const noBody = await api.post(`/api/partner/events/${ev.id}/purchases`, { headers: H });
  assert.equal(noBody.status, 422);
});

test('30 compras simultâneas via HTTP em lotação 5: 5×202 e 25×409, duas rodadas (F04-05, R07)', async () => {
  for (let round = 0; round < 2; round++) {
    const ev = await newEvent({ capacity: 5, price: '10' });
    const codes = await Promise.all(Array.from({ length: 30 }, (_, i) =>
      buy(ev.id, { buyerEmail: `carga${i}@example.com`, cardNumber: '4000000000000001' }).then((r) => r.status)));
    assert.equal(codes.filter((s) => s === 202).length, 5, `rodada ${round}`);
    assert.equal(codes.filter((s) => s === 409).length, 25, `rodada ${round}`);
    assert.equal((await inList(ev.id)).availableSeats, 0);
  }
});

test('ingresso comprado na vitrine é consultado pela API (CF-06)', async () => {
  const ev = await newEvent();
  const c = client(app.base);
  await c.post('/signup', { form: { name: 'Comprador', email: `${uniq('c')}@example.com`, password: 'segredo1' } });
  assert.equal((await c.post(`/events/${ev.id}/buy`, { form: { cardNumber: '4000000000000003' } })).status, 303);
  const code = /<code>([A-Z0-9]{8})<\/code>/.exec((await c.get('/my-tickets')).text)[1];
  const { rows } = await pool.query('SELECT id FROM tickets WHERE event_id = $1 AND user_id IS NOT NULL', [ev.id]);
  const t = await ticket(rows[0].id);
  assert.equal(t.code, code);
  assert.equal(t.eventId, ev.id);
});

test('ingresso inexistente → 404 ticket_not_found; rota desconhecida → 404 JSON (F04-04)', async () => {
  const r = await api.get('/api/partner/tickets/tkt_nao_existe', { headers: H });
  assert.equal(r.status, 404);
  assert.equal(r.text, '{"error":"ticket_not_found"}');
  const u = await api.get('/api/partner/nada', { headers: H });
  assert.equal(u.status, 404);
  assert.equal(u.text, '{"error":"not_found"}');
});
