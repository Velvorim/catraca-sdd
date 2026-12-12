import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, client, loggedIn, ORG_A, ORG_B, PARTICIPANT, localDate, uniq, waitFor, pool } from './helpers.js';
import { purchase } from '../src/purchase.js';

let app, orgA, orgB;
before(async () => {
  app = await startApp();
  orgA = await loggedIn(app.base, ORG_A);
  orgB = await loggedIn(app.base, ORG_B);
});
after(async () => { await app.close(); await pool.end(); });

async function publishedEvent(org, { capacity = 5, price = '100' } = {}) {
  const name = uniq('Festa ');
  const r = await org.post('/org/events', { form: { name, startsAt: localDate(30), venue: 'Galpão', capacity: String(capacity), price } });
  const id = r.location.split('/').pop();
  await org.post(`/org/events/${id}/publish`);
  return { id, name };
}

const status = async (id) => (await pool.query('SELECT status FROM tickets WHERE id = $1', [id])).rows[0].status;
const checkedIn = async (id) => (await pool.query('SELECT checked_in FROM tickets WHERE id = $1', [id])).rows[0].checked_in;

async function buy(eventId, cardNumber = '4000000000000001') {
  const { ticket } = await purchase(eventId, { buyerEmail: 'f05@example.com', cardNumber });
  if (cardNumber === '4000000000000001') await waitFor(async () => (await status(ticket.id)) === 'confirmed');
  return ticket;
}

const ci = async (org, eventId, code) => {
  const r = await org.post(`/org/events/${eventId}/checkin`, { form: { code } });
  return { status: r.status, text: r.text, msg: /<p class="checkin-result">([^<]*)<\/p>/.exec(r.text)?.[1] };
};

const painel = async (eventId) => {
  const html = (await orgA.get(`/org/events/${eventId}`)).text;
  const sec = /<section id="painel">([\s\S]*?)<\/section>/.exec(html)[1];
  return sec.match(/(Confirmados|Pendentes|Check-ins|Vagas disponíveis|Receita|Estornados): [^<]*/g);
};

test('check-in: as cinco mensagens na ordem de prioridade (R10)', async () => {
  const ev = await publishedEvent(orgA);
  const ok = await buy(ev.id);
  const pending = await buy(ev.id, '4000000000000003'); // lento: segue pendente durante o teste
  const evB = await publishedEvent(orgB);
  const other = await buy(evB.id);

  assert.equal((await ci(orgA, ev.id, 'ZZZZZZZZ')).msg, 'Ingresso inválido para este evento');
  assert.equal((await ci(orgA, ev.id, '')).msg, 'Ingresso inválido para este evento');
  assert.equal((await ci(orgA, ev.id, other.code)).msg, 'Ingresso inválido para este evento');
  assert.equal(await checkedIn(other.id), false);
  assert.equal((await ci(orgA, ev.id, pending.code)).msg, 'Ingresso não confirmado');

  const first = await ci(orgA, ev.id, ok.code);
  assert.equal(first.status, 200);
  assert.equal(first.msg, 'Entrada liberada');
  assert.equal((await ci(orgA, ev.id, ok.code)).msg, 'Ingresso já utilizado');
  assert.equal((await ci(orgA, ev.id, ` ${ok.code.toLowerCase()} `)).msg, 'Ingresso já utilizado');
});

test('código em minúsculas é aceito', async () => {
  const ev = await publishedEvent(orgA);
  const t = await buy(ev.id);
  assert.equal((await ci(orgA, ev.id, t.code.toLowerCase())).msg, 'Entrada liberada');
  assert.equal(await checkedIn(t.id), true);
});

test('evento cancelado vence pendente e já utilizado; painel zera vagas e receita (R10, R12)', async () => {
  const ev = await publishedEvent(orgA);
  const used = await buy(ev.id);
  const conf = await buy(ev.id);
  const pending = await buy(ev.id, '4000000000000003');
  assert.equal((await ci(orgA, ev.id, used.code)).msg, 'Entrada liberada');
  // F06 ainda não existe nesta base: simula o cancelamento direto no banco.
  await pool.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [ev.id]);
  await pool.query("UPDATE tickets SET status = 'refunded' WHERE event_id = $1 AND status = 'confirmed' AND id = $2", [ev.id, conf.id]);
  for (const t of [conf, pending, used]) assert.equal((await ci(orgA, ev.id, t.code)).msg, 'Evento cancelado');
  assert.equal((await ci(orgA, ev.id, 'ZZZZZZZZ')).msg, 'Ingresso inválido para este evento');
  const p = await painel(ev.id);
  assert.equal(p[3], 'Vagas disponíveis: 0');
  assert.equal(p[5], 'Estornados: 1');
});

test('check-in concorrente do mesmo ingresso: só um entra', async () => {
  const ev = await publishedEvent(orgA);
  const t = await buy(ev.id);
  const msgs = (await Promise.all(Array.from({ length: 5 }, () => ci(orgA, ev.id, t.code)))).map((r) => r.msg).sort();
  assert.deepEqual(msgs, ['Entrada liberada', ...Array(4).fill('Ingresso já utilizado')]);
});

test('painel: preço alterado no meio soma 100 + 100 + 150; estornado à parte (R03, R12)', async () => {
  const ev = await publishedEvent(orgA, { capacity: 4 });
  const t1 = await buy(ev.id);
  await buy(ev.id);
  const r = await orgA.post(`/org/events/${ev.id}`, { form: { name: ev.name, startsAt: localDate(30), venue: 'Galpão', capacity: '4', price: '150' } });
  assert.equal(r.status, 303);
  await buy(ev.id);
  assert.deepEqual(await painel(ev.id), [
    'Confirmados: 3', 'Pendentes: 0', 'Check-ins: 0', 'Vagas disponíveis: 1', 'Receita: R$ 350,00', 'Estornados: 0',
  ]);

  await buy(ev.id, '4000000000000003');
  await ci(orgA, ev.id, t1.code);
  assert.deepEqual(await painel(ev.id), [
    'Confirmados: 3', 'Pendentes: 1', 'Check-ins: 1', 'Vagas disponíveis: 0', 'Receita: R$ 350,00', 'Estornados: 0',
  ]);

  await pool.query("UPDATE tickets SET status = 'refunded' WHERE id = $1", [t1.id]);
  const p = await painel(ev.id);
  assert.equal(p[0], 'Confirmados: 2');
  assert.equal(p[4], 'Receita: R$ 250,00');
  assert.equal(p[5], 'Estornados: 1');
});

test('organizador B: 404 no POST e na página, sem painel nem dados (R13)', async () => {
  const ev = await publishedEvent(orgA);
  const t = await buy(ev.id);
  const r = await ci(orgB, ev.id, t.code);
  assert.equal(r.status, 404);
  assert.doesNotMatch(r.text, new RegExp(ev.name));
  assert.equal(r.msg, undefined);
  assert.equal(await checkedIn(t.id), false);
  const g = await orgB.get(`/org/events/${ev.id}`);
  assert.equal(g.status, 404);
  assert.doesNotMatch(g.text, /id="painel"|Confirmados:/);
});

test('participante 403 e visitante 303 /login; nenhum ingresso muda (CF-07)', async () => {
  const ev = await publishedEvent(orgA);
  const t = await buy(ev.id);
  const p = await loggedIn(app.base, PARTICIPANT);
  assert.equal((await p.post(`/org/events/${ev.id}/checkin`, { form: { code: t.code } })).status, 403);
  const v = await client(app.base).post(`/org/events/${ev.id}/checkin`, { form: { code: t.code } });
  assert.equal(v.status, 303);
  assert.equal(v.location, '/login');
  assert.equal(await checkedIn(t.id), false);
});
