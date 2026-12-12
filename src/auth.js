import { Router } from 'express';
import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { q } from './db.js';
import { newId, newToken } from './ids.js';
import { page, send, esc } from './views.js';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const got = scryptSync(password, salt, 64);
  return timingSafeEqual(got, Buffer.from(hash, 'hex'));
}

function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

const COOKIE = 'sid';
const setSession = (res, token) =>
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax`);

export async function currentUser(req, _res, next) {
  try {
    const token = readCookie(req, COOKIE);
    req.user = null;
    if (token) {
      const { rows } = await q(
        'SELECT u.id, u.name, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = $1',
        [token]
      );
      req.user = rows[0] || null;
    }
    next();
  } catch (err) {
    next(err);
  }
}

// Visitante vai para o login; papel errado recebe 403 sem nenhum dado.
export const requireRole = (role) => (req, res, next) => {
  if (!req.user) return res.redirect(303, '/login');
  if (req.user.role !== role) return send(res, 403, page(req, 'Acesso restrito', '<p>Esta área não está disponível para a sua conta.</p>'));
  next();
};

async function startSession(res, userId) {
  const token = newToken();
  await q('INSERT INTO sessions (token, user_id) VALUES ($1, $2)', [token, userId]);
  setSession(res, token);
}

const signupForm = (req, error = '', v = {}) =>
  page(req, 'Criar conta', `${error ? `<p class="error">${esc(error)}</p>` : ''}
<form method="post" action="/signup">
  <label>Nome <input name="name" value="${esc(v.name)}" required></label><br>
  <label>E-mail <input name="email" type="email" value="${esc(v.email)}" required></label><br>
  <label>Senha <input name="password" type="password" minlength="6" required></label><br>
  <button>Criar conta</button>
</form>`);

const loginForm = (req, error = '') =>
  page(req, 'Entrar', `${error ? `<p class="error">${esc(error)}</p>` : ''}
<form method="post" action="/login">
  <label>E-mail <input name="email" type="email" required></label><br>
  <label>Senha <input name="password" type="password" required></label><br>
  <button>Entrar</button>
</form><p>Não tem conta? <a href="/signup">Criar conta</a></p>`);

export const authRouter = Router();

authRouter.get('/signup', (req, res) => send(res, 200, signupForm(req)));

authRouter.post('/signup', async (req, res) => {
  const name = String(req.body.name ?? '').trim();
  const email = String(req.body.email ?? '').trim().toLowerCase();
  const password = String(req.body.password ?? '');
  const error = !name ? 'Nome é obrigatório'
    : !EMAIL_RE.test(email) ? 'E-mail inválido'
    : password.length < 6 ? 'A senha precisa ter pelo menos 6 caracteres'
    : null;
  if (error) return send(res, 422, signupForm(req, error, { name, email }));
  const id = newId('usr');
  const { rowCount } = await q(
    `INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, 'participant')
     ON CONFLICT (email) DO NOTHING`,
    [id, name, email, hashPassword(password)]
  );
  if (!rowCount) return send(res, 422, signupForm(req, 'E-mail já cadastrado', { name, email }));
  await startSession(res, id);
  res.redirect(303, '/');
});

authRouter.get('/login', (req, res) => send(res, 200, loginForm(req)));

authRouter.post('/login', async (req, res) => {
  const email = String(req.body.email ?? '').trim().toLowerCase();
  const { rows } = await q('SELECT id, role, password_hash FROM users WHERE email = $1', [email]);
  const user = rows[0];
  if (!user || !verifyPassword(String(req.body.password ?? ''), user.password_hash)) {
    return send(res, 401, loginForm(req, 'E-mail ou senha inválidos'));
  }
  await startSession(res, user.id);
  res.redirect(303, user.role === 'organizer' ? '/org' : '/');
});

authRouter.post('/logout', async (req, res) => {
  const token = readCookie(req, COOKIE);
  if (token) await q('DELETE FROM sessions WHERE token = $1', [token]);
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.redirect(303, '/');
});
