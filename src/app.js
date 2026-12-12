import express from 'express';
import { authRouter, currentUser, requireRole } from './auth.js';
import { page, send } from './views.js';
import { eventsRouter } from './events.js';
import { storefrontRouter } from './storefront.js';
import { cancelRouter } from './cancel.js';
import { checkinRouter } from './checkin.js';
import { partnerRouter } from './partner.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');

  // Rotas JSON (API de parceiros) entram aqui, antes do parser de formulário.
  app.use('/api/partner', partnerRouter);

  app.use(express.urlencoded({ extended: false }));
  app.use((req, _res, next) => { req.body ??= {}; next(); });
  app.use(currentUser);
  app.get('/health', (_req, res) => res.type('text').send('ok'));
  app.use(authRouter);

  // Toda a área do organizador passa por esta guarda (R13); as features montam rotas abaixo dela.
  app.use('/org', requireRole('organizer'));

  app.use('/org', eventsRouter);
  app.use('/org', checkinRouter);

  app.use(storefrontRouter);

  // Rotas das features entram aqui.
  app.use('/org', cancelRouter);

  app.use((req, res) => send(res, 404, page(req, 'Página não encontrada', '<p>Nada por aqui.</p>')));
  app.use((err, req, res, _next) => {
    console.error(err);
    send(res, 500, page(req, 'Erro', '<p>Erro inesperado.</p>'));
  });
  return app;
}
