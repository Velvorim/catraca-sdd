# F02 — Plano

1. `src/events.js`: `parseEventForm(body)` com as validações de R01 e as mensagens da spec.
2. `seats()`, `getOwnedEvent()`, `formatStartsAt()`, `manageSections`, `renderManage()`.
3. Rotas `GET /org`, `GET /org/events/new`, `POST /org/events`, `GET /org/events/:id`.
4. Edição em `tx` com `FOR UPDATE` e verificação de lotação (R03); publicação.
5. Montar o router em `src/app.js` atrás de `requireRole('organizer')`.
6. Testes `tests/f02-events.test.js`; `npm run gates`.
