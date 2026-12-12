import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, client, loggedIn, ORG_A, ORG_B, PARTICIPANT, uniq, pool } from './helpers.js';
import { seed } from '../src/seed.js';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.close(); await pool.end(); });

test('health responde 200', async () => {
  const r = await client(app.base).get('/health');
  assert.equal(r.status, 200);
});

test('contas da seed fazem login e caem na área certa', async () => {
  for (const [email, dest] of [[ORG_A, '/org'], [ORG_B, '/org'], [PARTICIPANT, '/']]) {
    const r = await client(app.base).login(email);
    assert.equal(r.status, 303, email);
    assert.equal(r.location, dest, email);
  }
});

test('senha errada é recusada', async () => {
  const r = await client(app.base).login(ORG_A, 'errada');
  assert.equal(r.status, 401);
  assert.match(r.text, /E-mail ou senha inválidos/);
});

test('seed pode rodar de novo sem erro e sem duplicar', async () => {
  await seed();
  await seed();
  const { rows } = await pool.query("SELECT count(*)::int n FROM users WHERE email LIKE '%@catraca.dev'");
  assert.equal(rows[0].n, 3);
});

test('participante se cadastra, entra e sai', async () => {
  const c = client(app.base);
  const email = `${uniq('p')}@example.com`;
  const r = await c.post('/signup', { form: { name: 'Fulana', email, password: 'segredo1' } });
  assert.equal(r.status, 303);
  assert.match((await c.get('/')).text, /Fulana/);
  assert.equal((await c.post('/logout')).status, 303);
  assert.doesNotMatch((await c.get('/')).text, /Fulana/);
  const again = await client(app.base).login(email, 'segredo1');
  assert.equal(again.status, 303);
  assert.equal(again.location, '/');
});

test('cadastro com e-mail repetido ou dados inválidos é recusado', async () => {
  const c = client(app.base);
  let r = await c.post('/signup', { form: { name: 'X', email: PARTICIPANT, password: 'segredo1' } });
  assert.equal(r.status, 422);
  assert.match(r.text, /E-mail já cadastrado/);
  r = await c.post('/signup', { form: { name: '', email: 'a@b.com', password: 'segredo1' } });
  assert.equal(r.status, 422);
  r = await c.post('/signup', { form: { name: 'X', email: 'sem-arroba', password: 'segredo1' } });
  assert.equal(r.status, 422);
});

test('visitante e participante não acessam a área de organizador (R13)', async () => {
  const v = await client(app.base).get('/org');
  assert.equal(v.status, 303);
  assert.equal(v.location, '/login');
  const p = await (await loggedIn(app.base, PARTICIPANT)).get('/org');
  assert.equal(p.status, 403);
  assert.match(p.text, /Acesso restrito/);
});
