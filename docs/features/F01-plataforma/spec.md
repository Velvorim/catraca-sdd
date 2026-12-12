# F01 — Plataforma e contas · Spec

Feature de fundação (wave 1). Complexidade: média. PRD: `docs/prd.md` §3 F01.

## Decisões técnicas

| Tema | Decisão | Por quê |
|---|---|---|
| Runtime | Node.js 22 (ESM, JavaScript puro, sem build) | o avaliador tem Node LTS; sem etapa de transpile |
| HTTP | Express 4 | maduro, conhecido por todos os agentes |
| Banco | PostgreSQL 16 em container | transações e `SELECT … FOR UPDATE` garantem R07 |
| Driver | `pg` (SQL escrito à mão) | sem ORM; as queries críticas ficam visíveis |
| UI | HTML gerado no servidor, formulários POST + redirect 303 | nada de design é avaliado; testável com `curl` |
| Senha | `crypto.scrypt` com salt aleatório | stdlib, sem dependência |
| Sessão | token aleatório em cookie `sid` (HttpOnly, SameSite=Lax) + tabela `sessions` | logout apaga a linha |
| Testes | `node:test` + `fetch` contra o app em porta efêmera | sem dependência de dev |
| Ambiente | Docker Compose: `db` (sem porta exposta) + `app` (porta 3000) | um comando sobe tudo |

## Componentes

- `src/db.js` — `pool`, `q(sql, params)`, `tx(fn)` (BEGIN/COMMIT/ROLLBACK), `migrate()` que aplica `src/schema.sql` (idempotente, `IF NOT EXISTS`).
- `src/schema.sql` — esquema completo do domínio (para não haver migração concorrente na wave paralela):
  - `users(id text pk, name, email unique, password_hash, role 'organizer'|'participant', created_at)`
  - `sessions(token text pk, user_id fk, created_at)`
  - `events(id text pk, organizer_id fk, name, starts_at timestamptz, venue, capacity int ≥1, price_cents int >0, status 'draft'|'published'|'cancelled', created_at, cancelled_at)`
  - `tickets(id text pk, event_id fk, user_id fk null, buyer_email, code text unique, status, price_cents, card_last4, checked_in bool, created_at, resolved_at)` + índice `(event_id, status)`
- `src/ids.js` — `newId(prefix)` (`evt_`, `tkt_`, `usr_`), `newCode()` (8 chars `A-Z2-9` sem ambíguos).
- `src/auth.js` — `hashPassword`, `verifyPassword`, `currentUser(req)` (middleware que preenche `req.user`), `requireRole(role)`:
  visitante → 303 `/login`; papel errado → 403 "Acesso restrito" sem dados.
  Rotas: `GET/POST /signup`, `GET/POST /login`, `POST /logout`.
- `src/views.js` — `esc()` (escape HTML), `page(req, title, body)` com cabeçalho (vitrine, meus ingressos ou área do organizador, sair).
- `src/app.js` — monta Express, parsers, `currentUser`, `/health` e os routers das features.
- `src/server.js` — `migrate()`, `seed()`, `listen(PORT)`; tratamento de SIGTERM.
- `src/seed.js` — upsert por e-mail (`ON CONFLICT (email) DO UPDATE`), roda a cada boot sem erro.
- `scripts/gates.mjs` — sobe `compose.gates.yaml` (projeto `catraca-gates`, banco próprio), roda `node --check` em `src/**` e `node --test`, derruba com `-v`, devolve o exit code.
- `tests/helpers.js` — `startApp()` (porta efêmera, banco de teste), `client()` com cookie jar, `login()`, `futureDate()`.

## Contrato de rotas

| Rota | Entrada | Saída |
|---|---|---|
| `GET /health` | — | 200 `ok` |
| `POST /signup` | `name, email, password` (form) | 303 `/` com sessão; 422 com mensagem (campos, e-mail repetido) |
| `POST /login` | `email, password` | 303 `/org` (organizador) ou `/` (participante); 401 "E-mail ou senha inválidos" |
| `POST /logout` | — | 303 `/`, sessão apagada |

## Configuração (env)

| Variável | Padrão no compose | Uso |
|---|---|---|
| `DATABASE_URL` | `postgres://catraca:catraca@db:5432/catraca` | banco |
| `PORT` | `3000` | HTTP |
| `PARTNER_API_KEY` | `catraca-parceiro-local` | chave da API (F04); credencial local de demonstração, documentada no README |
| `GATEWAY_DELAY_SCALE` | `1` | multiplica os atrasos do gateway simulado; testes usam `0.01` |

## Seed

| Conta | E-mail | Senha |
|---|---|---|
| Organizador A | `organizador.a@catraca.dev` | `catraca123` |
| Organizador B | `organizador.b@catraca.dev` | `catraca123` |
| Participante | `participante@catraca.dev` | `catraca123` |

## Comandos do harness

- `npm run up` → `docker compose up -d --build --wait` (healthcheck do app em `/health`).
- `npm run down` → `docker compose down --remove-orphans` (mantém o volume; a seed é idempotente).
- `npm run gates` → `node scripts/gates.mjs`.
- `npm run fluxo` → `bash scripts/fluxo.sh` (fluxo do avaliador automatizado; lento, fora dos gates).

## Testes

`tests/f01-auth.test.js`: cadastro, e-mail repetido, login de cada conta da seed, logout, `requireRole` (visitante → 303, participante em `/org` → 403), seed rodando duas vezes.

## Fora desta feature

Eventos (F02), compra (F03), API (F04), check-in/painel (F05), cancelamento (F06).
