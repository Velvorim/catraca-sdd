import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, client, loggedIn, ORG_A, PARTICIPANT, localDate, uniq, waitFor, sleep, pool } from './helpers.js';
import { purchase, settle } from '../src/purchase.js';
import { plan } from '../src/gateway.js';

let app, org;
before(async () => {
  app = await startApp();
  org = await loggedIn(app.base, ORG_A);
});
after(async () => { await app.close(); await pool.end(); });

async function publishedEvent({ capacity = 2, price = '100', publish = true } = {}) {
  const name = uniq('Show ');
  const r = await org.post('/org/events', { form: { name, startsAt: localDate(30), venue: 'Porão', capacity: String(capacity), price } });
  const id = r.location.split('/').pop();
  if (publish) await org.post(`/org/events/${id}/publish`);
  return { id, name };
}

async function newParticipant() {
  const c = client(app.base);
  const r = await c.post('/signup', { form: { name: 'Comprador', email: `${uniq('c')}@example.com`, password: 'segredo1' } });
  assert.equal(r.status, 303);
  return c;
}

const ticketStatus = async (id) => (await pool.query('SELECT status FROM tickets WHERE id = $1', [id])).rows[0].status;
const occupied = async (eventId) => (await pool.query(
  "SELECT count(*)::int n FROM tickets WHERE event_id = $1 AND status IN ('pending','confirmed')", [eventId])).rows[0].n;

test('gateway simulado segue a tabela do brief', () => {
  const scale = Number(process.env.GATEWAY_DELAY_SCALE ?? 1);
  for (const [card, result, min, max] of [
    ['4000000000000001', 'approved', 2, 4.5], ['4000000000000002', 'declined', 2, 4.5],
    ['4000000000000003', 'approved', 30, 40], ['4000000000000004', 'declined', 30, 40],
    ['4000000000000009', 'declined', 2, 4.5],
  ]) {
    for (let i = 0; i < 20; i++) {
      const p = plan(card);
      assert.equal(p.result, result, card);
      assert.ok(p.delayMs >= min * 1000 * scale && p.delayMs <= max * 1000 * scale, `${card} ${p.delayMs}`);
    }
  }
});

test('compra na vitrine nasce pendente e confirma; aparece em Meus ingressos (R06, R08, R09)', async () => {
  const ev = await publishedEvent();
  const c = await newParticipant();
  // cartão lento (0003) para observar o pendente sem corrida com o gateway acelerado dos testes
  const r = await c.post(`/events/${ev.id}/buy`, { form: { cardNumber: '4000000000000003' } });
  assert.equal(r.status, 303);
  assert.equal(r.location, '/my-tickets');
  const mine = await c.get('/my-tickets');
  assert.match(mine.text, new RegExp(ev.name));
  assert.match(mine.text, /pendente/);
  const code = /<code>([A-Z0-9]{8})<\/code>/.exec(mine.text)[1];
  await waitFor(async () => /confirmado/.test((await c.get('/my-tickets')).text));
  assert.match((await c.get('/my-tickets')).text, new RegExp(code));
});

test('pendente ocupa vaga; recusa libera (R05, R08)', async () => {
  const ev = await publishedEvent({ capacity: 1 });
  const r = await purchase(ev.id, { buyerEmail: 'a@example.com', cardNumber: '4000000000000002' });
  assert.equal(r.ticket.status, 'pending');
  assert.equal(await occupied(ev.id), 1);
  assert.equal((await purchase(ev.id, { buyerEmail: 'b@example.com', cardNumber: '4000000000000001' })).error, 'sold_out');
  await waitFor(async () => (await ticketStatus(r.ticket.id)) === 'declined');
  assert.equal(await occupied(ev.id), 0);
  assert.ok((await purchase(ev.id, { buyerEmail: 'b@example.com', cardNumber: '4000000000000001' })).ticket);
});

test('cartão lento 0004 recusa e 0003 aprova depois do atraso', async () => {
  const ev = await publishedEvent({ capacity: 5 });
  const slowNo = await purchase(ev.id, { buyerEmail: 'a@example.com', cardNumber: '4000000000000004' });
  const slowYes = await purchase(ev.id, { buyerEmail: 'a@example.com', cardNumber: '4000000000000003' });
  await sleep(150);
  assert.equal(await ticketStatus(slowNo.ticket.id), 'pending');
  await waitFor(async () => (await ticketStatus(slowNo.ticket.id)) === 'declined');
  await waitFor(async () => (await ticketStatus(slowYes.ticket.id)) === 'confirmed');
});

test('sem vaga a vitrine exibe Ingressos esgotados e recusa a compra (R07)', async () => {
  const ev = await publishedEvent({ capacity: 1 });
  const c = await newParticipant();
  assert.equal((await c.post(`/events/${ev.id}/buy`, { form: { cardNumber: '4000000000000001' } })).status, 303);
  const home = await c.get('/');
  const card = home.text.split(`data-event-id="${ev.id}"`)[1].split('</article>')[0];
  assert.match(card, /Ingressos esgotados/);
  assert.match(card, /Vagas disponíveis: 0/);
  assert.doesNotMatch(card, /Comprar/);
  const again = await c.post(`/events/${ev.id}/buy`, { form: { cardNumber: '4000000000000001' } });
  assert.equal(again.status, 409);
  assert.match(again.text, /Ingressos esgotados/);
  assert.equal(await occupied(ev.id), 1);
});

test('rascunho fica fora da vitrine e não vende; publicado aparece (R02, CF-03)', async () => {
  const draft = await publishedEvent({ publish: false });
  assert.doesNotMatch((await client(app.base).get('/')).text, new RegExp(draft.name));
  assert.equal((await purchase(draft.id, { buyerEmail: 'a@example.com', cardNumber: '4000000000000001' })).error, 'event_not_available');
  await org.post(`/org/events/${draft.id}/publish`);
  assert.match((await client(app.base).get('/')).text, new RegExp(draft.name));
});

test('cartão sem 16 dígitos não cria ingresso', async () => {
  const ev = await publishedEvent();
  const c = await newParticipant();
  for (const cardNumber of ['123', '40000000000000011', '400000000000000a']) {
    const r = await c.post(`/events/${ev.id}/buy`, { form: { cardNumber } });
    assert.equal(r.status, 422);
  }
  assert.equal(await occupied(ev.id), 0);
});

test('30 compras simultâneas em lotação 5: exatamente 5 sucessos, em 3 rodadas (R07)', async () => {
  for (let round = 0; round < 3; round++) {
    const ev = await publishedEvent({ capacity: 5, price: '10' });
    const results = await Promise.all(Array.from({ length: 30 }, (_, i) =>
      purchase(ev.id, { buyerEmail: `carga${i}@example.com`, cardNumber: '4000000000000001' })));
    assert.equal(results.filter((r) => r.ticket).length, 5, `rodada ${round}`);
    assert.equal(results.filter((r) => r.error === 'sold_out').length, 25, `rodada ${round}`);
    assert.equal(await occupied(ev.id), 5);
  }
});

test('30 compras simultâneas pela vitrine também param na lotação (R07)', async () => {
  const ev = await publishedEvent({ capacity: 5 });
  const c = await newParticipant();
  const codes = await Promise.all(Array.from({ length: 30 }, () =>
    c.post(`/events/${ev.id}/buy`, { form: { cardNumber: '4000000000000001' } }).then((r) => r.status)));
  assert.equal(codes.filter((s) => s === 303).length, 5);
  assert.equal(codes.filter((s) => s === 409).length, 25);
});

test('editar lotação abaixo das ocupadas depois de vender é recusado (CF-03, R03)', async () => {
  const ev = await publishedEvent({ capacity: 3 });
  await purchase(ev.id, { buyerEmail: 'a@example.com', cardNumber: '4000000000000001' });
  await purchase(ev.id, { buyerEmail: 'b@example.com', cardNumber: '4000000000000003' });
  const r = await org.post(`/org/events/${ev.id}`, { form: { name: ev.name, startsAt: localDate(30), venue: 'Porão', capacity: '1', price: '100' } });
  assert.equal(r.status, 422);
  assert.match(r.text, /vagas ocupadas \(2\)/);
});

test('Meus ingressos é de cada participante (CF-02, R09)', async () => {
  const ev = await publishedEvent({ capacity: 3 });
  const c1 = await newParticipant();
  await c1.post(`/events/${ev.id}/buy`, { form: { cardNumber: '4000000000000001' } });
  const c2 = await loggedIn(app.base, PARTICIPANT);
  assert.doesNotMatch((await c2.get('/my-tickets')).text, new RegExp(ev.name));
  assert.equal((await client(app.base).post(`/events/${ev.id}/buy`, { form: { cardNumber: '4000000000000001' } })).status, 303);
  assert.equal((await org.post(`/events/${ev.id}/buy`, { form: { cardNumber: '4000000000000001' } })).status, 403);
});

test('settle só altera ingresso pendente (base do R11)', async () => {
  const ev = await publishedEvent({ capacity: 2 });
  const r = await purchase(ev.id, { buyerEmail: 'a@example.com', cardNumber: '4000000000000003' });
  await pool.query("UPDATE tickets SET status = 'cancelled' WHERE id = $1", [r.ticket.id]);
  assert.equal(await settle(r.ticket.id, 'approved'), false);
  assert.equal(await ticketStatus(r.ticket.id), 'cancelled');
});

test('nenhuma coluna guarda o número completo do cartão', async () => {
  const ev = await publishedEvent();
  const r = await purchase(ev.id, { buyerEmail: 'a@example.com', cardNumber: '4000000000000001' });
  const { rows } = await pool.query('SELECT * FROM tickets WHERE id = $1', [r.ticket.id]);
  assert.equal(rows[0].card_last4, '0001');
  assert.ok(!Object.values(rows[0]).includes('4000000000000001'));
});
