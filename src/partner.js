import { Router, json } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';

const sha = (s) => createHash('sha256').update(String(s)).digest();

// CF-04: só a PARTNER_API_KEY da plataforma autentica; comparação em tempo constante (SHA-256, tamanho fixo).
export function requireApiKey(req, res, next) {
  const expected = process.env.PARTNER_API_KEY;
  const given = req.get('x-api-key');
  if (!expected || !given || !timingSafeEqual(sha(given), sha(expected))) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  next();
}

export const partnerRouter = Router();

// A chave vem antes do parser: 401 tem precedência sobre 422.
partnerRouter.use(requireApiKey);
partnerRouter.use(json());

partnerRouter.use((_req, res) => res.status(404).json({ error: 'not_found' }));
// eslint-disable-next-line no-unused-vars
partnerRouter.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed' || err.status === 400) return res.status(422).json({ error: 'invalid_request' });
  console.error(err);
  res.status(500).json({ error: 'internal_error' });
});
