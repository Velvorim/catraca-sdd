# F03 — Plano

1. `src/gateway.js`: tabela de finais, atraso aleatório × `GATEWAY_DELAY_SCALE`.
2. `src/purchase.js`: `validatePurchase`, `purchase` (tx + `FOR UPDATE` + `seats` + insert), `settle`, `resumePending`, `STATUS_LABEL`.
3. `src/storefront.js`: vitrine `GET /`, `POST /events/:id/buy`, `GET /my-tickets`.
4. Montar em `src/app.js`; chamar `resumePending()` em `src/server.js`.
5. Testes `tests/f03-purchase.test.js`, incluindo a rajada concorrente repetida.
6. Verificação manual com atraso real (0001 em ≤ 5 s; 0004 ~30–40 s).
