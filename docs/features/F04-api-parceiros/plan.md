# F04 — Plano

1. `src/partner.js`: middleware de chave (timing-safe), `express.json()` com tratamento de erro → 422.
2. `GET /events` (query com contagem de vagas), `POST /events/:id/purchases` (delegando a `purchase`), `GET /tickets/:id`.
3. Montar em `src/app.js` antes dos parsers globais.
4. Testes `tests/f04-partner.test.js`; `npm run gates`.
