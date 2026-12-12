# F01 — Plano

1. **Esqueleto:** `package.json` (scripts `up/down/gates/fluxo/test`), `Dockerfile`, `compose.yaml`, `compose.gates.yaml`, `.gitattributes` (LF), `.dockerignore`.
2. **Banco:** `src/db.js` + `src/schema.sql` com as quatro tabelas.
3. **Auth:** `src/auth.js` (scrypt, sessões, `currentUser`, `requireRole`, rotas signup/login/logout) e `src/views.js`.
4. **App e servidor:** `src/app.js`, `src/server.js`, `/health`, seed idempotente em `src/seed.js`.
5. **Gates:** `scripts/gates.mjs` + `tests/helpers.js` + `tests/f01-auth.test.js`.
6. **Harness de agentes:** `AGENTS.md`, `CLAUDE.md` → `AGENTS.md`, `docs/state.json`.
7. **Verificação:** `npm run up`, login das três contas, `npm run down`, `npm run up` de novo, `npm run gates`.
