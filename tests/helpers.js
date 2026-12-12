import { createApp } from '../src/app.js';
import { migrate, pool } from '../src/db.js';
import { seed } from '../src/seed.js';

export { pool };
export const PASSWORD = 'catraca123';
export const ORG_A = 'organizador.a@catraca.dev';
export const ORG_B = 'organizador.b@catraca.dev';
export const PARTICIPANT = 'participante@catraca.dev';

// Sobe o app numa porta efêmera contra o banco de DATABASE_URL.
export async function startApp() {
  await migrate();
  await seed();
  const server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((r) => server.close(r)) };
}

// Cliente HTTP com cookie jar; não segue redirects (o teste vê o 303).
export function client(base) {
  let cookie = '';
  async function req(method, path, { form, json, headers = {} } = {}) {
    const h = { ...headers };
    if (cookie) h.cookie = cookie;
    let body;
    if (form) { h['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString(); }
    if (json !== undefined) { h['content-type'] = 'application/json'; body = typeof json === 'string' ? json : JSON.stringify(json); }
    const res = await fetch(base + path, { method, headers: h, body, redirect: 'manual' });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    const text = await res.text();
    return { status: res.status, location: res.headers.get('location'), text, json: () => JSON.parse(text) };
  }
  return {
    get: (p, o) => req('GET', p, o),
    post: (p, o) => req('POST', p, o),
    login: (email, password = PASSWORD) => req('POST', '/login', { form: { email, password } }),
  };
}

export async function loggedIn(base, email) {
  const c = client(base);
  const r = await c.login(email);
  if (r.status !== 303) throw new Error(`login falhou para ${email}: ${r.status}`);
  return c;
}

// datetime-local (UTC-03:00) a N dias de agora.
export function localDate(days) {
  const d = new Date(Date.now() + days * 864e5 - 3 * 3600e3);
  return d.toISOString().slice(0, 16);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function waitFor(fn, { timeout = 3000, step = 25 } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('waitFor: tempo esgotado');
    await sleep(step);
  }
}

export const uniq = (p = 'x') => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
