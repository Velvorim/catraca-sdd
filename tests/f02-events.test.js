import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, client, loggedIn, ORG_A, ORG_B, PARTICIPANT, localDate, uniq, pool } from './helpers.js';
import { parsePrice, formatStartsAt } from '../src/events.js';

let app, a, b;
before(async () => {
  app = await startApp();
  a = await loggedIn(app.base, ORG_A);
  b = await loggedIn(app.base, ORG_B);
});
after(async () => { await app.close(); await pool.end(); });

const form = (o = {}) => ({ name: uniq('Evento '), startsAt: localDate(30), venue: 'Bar do Zé', capacity: '2', price: '100,00', ...o });

async function create(c, o) {
  const r = await c.post('/org/events', { form: form(o) });
  assert.equal(r.status, 303, r.text);
  return r.location.split('/').pop();
}

test('preço em reais vira centavos e startsAt sai em -03:00', () => {
  assert.equal(parsePrice('100'), 10000);
  assert.equal(parsePrice('100,00'), 10000);
  assert.equal(parsePrice('150.5'), 15050);
  assert.ok(Number.isNaN(parsePrice('abc')));
  assert.equal(formatStartsAt(new Date('2026-12-06T00:00:00Z')), '2026-12-05T21:00:00-03:00');
});

test('cria rascunho com os dados e a página de gestão própria (R01, R02, R04)', async () => {
  const id = await create(a, { name: 'Jazz no Porão' });
  assert.match(id, /^evt_/);
  const r = await a.get(`/org/events/${id}`);
  assert.equal(r.status, 200);
  assert.match(r.text, /Jazz no Porão/);
  assert.match(r.text, /Rascunho/);
  assert.match(r.text, /R\$ 100,00/);
  assert.match(r.text, /Publicar/);
  const { rows } = await pool.query('SELECT status, capacity, price_cents FROM events WHERE id = $1', [id]);
  assert.deepEqual(rows[0], { status: 'draft', capacity: 2, price_cents: 10000 });
});

test('dados inválidos são rejeitados (R01)', async () => {
  for (const [o, msg] of [
    [{ name: '' }, /Nome é obrigatório/],
    [{ venue: '' }, /Local é obrigatório/],
    [{ startsAt: 'amanhã' }, /Data de início inválida/],
    [{ capacity: '0' }, /Lotação deve ser/],
    [{ capacity: '1.5' }, /Lotação deve ser/],
    [{ price: '0' }, /Preço deve ser maior que zero/],
  ]) {
    const r = await a.post('/org/events', { form: form(o) });
    assert.equal(r.status, 422, JSON.stringify(o));
    assert.match(r.text, msg);
  }
});

test('data no passado é rejeitada ao criar e ao editar (R01)', async () => {
  let r = await a.post('/org/events', { form: form({ startsAt: localDate(-1) }) });
  assert.equal(r.status, 422);
  assert.match(r.text, /A data de início precisa estar no futuro/);
  const id = await create(a);
  r = await a.post(`/org/events/${id}`, { form: form({ startsAt: localDate(-1) }) });
  assert.equal(r.status, 422);
  assert.match(r.text, /A data de início precisa estar no futuro/);
});

test('publicar tira do rascunho; publicar de novo é recusado (R02)', async () => {
  const id = await create(a);
  assert.equal((await a.post(`/org/events/${id}/publish`)).status, 303);
  const { rows } = await pool.query('SELECT status FROM events WHERE id = $1', [id]);
  assert.equal(rows[0].status, 'published');
  assert.equal((await a.post(`/org/events/${id}/publish`)).status, 409);
});

test('lotação não fica abaixo das vagas ocupadas; aumentar é aceito (R03, R05)', async () => {
  const id = await create(a, { capacity: '3' });
  await pool.query(
    `INSERT INTO tickets (id, event_id, buyer_email, code, status, price_cents) VALUES
     ($1, $2, 'x@x.com', $3, 'pending', 10000), ($4, $2, 'x@x.com', $5, 'confirmed', 10000), ($6, $2, 'x@x.com', $7, 'declined', 10000)`,
    [uniq('tkt_'), id, uniq('C').slice(0, 12), uniq('tkt_'), uniq('D').slice(0, 12), uniq('tkt_'), uniq('E').slice(0, 12)]
  );
  let r = await a.post(`/org/events/${id}`, { form: form({ capacity: '1' }) });
  assert.equal(r.status, 422);
  assert.match(r.text, /A lotação não pode ser menor que as vagas ocupadas \(2\)/);
  r = await a.post(`/org/events/${id}`, { form: form({ capacity: '2', price: '150' }) });
  assert.equal(r.status, 303);
  r = await a.post(`/org/events/${id}`, { form: form({ capacity: '10' }) });
  assert.equal(r.status, 303);
  const { rows } = await pool.query('SELECT capacity FROM events WHERE id = $1', [id]);
  assert.equal(rows[0].capacity, 10);
});

test('evento cancelado não pode ser editado nem publicado', async () => {
  const id = await create(a);
  await pool.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [id]);
  assert.equal((await a.post(`/org/events/${id}`, { form: form() })).status, 409);
  assert.equal((await a.post(`/org/events/${id}/publish`)).status, 409);
  const page = await a.get(`/org/events/${id}`);
  assert.doesNotMatch(page.text, /Salvar alterações/);
  assert.doesNotMatch(page.text, />Publicar</);
});

test('organizador B não vê nem opera evento de A (R13)', async () => {
  const name = uniq('Segredo de A ');
  const id = await create(a, { name, capacity: '7' });
  const list = await b.get('/org');
  assert.equal(list.status, 200);
  assert.doesNotMatch(list.text, new RegExp(name));
  const direct = await b.get(`/org/events/${id}`);
  assert.equal(direct.status, 404);
  assert.doesNotMatch(direct.text, new RegExp(name));
  assert.doesNotMatch(direct.text, /Lotação/);
  assert.equal((await b.post(`/org/events/${id}/publish`)).status, 404);
  assert.equal((await b.post(`/org/events/${id}`, { form: form({ name: 'hack' }) })).status, 404);
  const { rows } = await pool.query('SELECT name, status FROM events WHERE id = $1', [id]);
  assert.deepEqual(rows[0], { name, status: 'draft' });
  assert.match((await a.get('/org')).text, new RegExp(name));
});

test('participante e visitante não acessam a gestão (CF-01, R13)', async () => {
  const id = await create(a);
  const p = await loggedIn(app.base, PARTICIPANT);
  const r = await p.get(`/org/events/${id}`);
  assert.equal(r.status, 403);
  assert.doesNotMatch(r.text, /Bar do Zé/);
  const v = await client(app.base).get(`/org/events/${id}`);
  assert.equal(v.status, 303);
  assert.equal((await p.post('/org/events', { form: form() })).status, 403);
});
