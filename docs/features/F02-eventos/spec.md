# F02 — Gestão de eventos · Spec

Wave 2. Complexidade: média. Consome F01 (app, `db`/`tx`, `requireRole('organizer')`, `page`/`esc`).

## Decisões técnicas

- **Módulo único** `src/events.js`, com o router montado em `/org` e as funções exportadas para F03–F06.
- **Escopo do dono no SQL:** toda leitura da área do organizador passa por
  `getOwnedEvent(userId, id)` = `SELECT … WHERE id=$1 AND organizer_id=$2`. Evento de outro organizador
  e evento inexistente dão a **mesma** resposta 404 "Evento não encontrado", sem nenhum dado (R13).
- **Datas:** o formulário usa `<input type="datetime-local">`; o valor `YYYY-MM-DDTHH:MM` é interpretado em
  UTC−03:00 (`America/Sao_Paulo`, sem horário de verão). `formatStartsAt(date)` devolve ISO com `-03:00`
  (usado pela API, F04). Validação: `starts_at > now()` ao criar **e** ao editar (R01).
- **Preço:** campo em reais (`100`, `100,00`, `100.00`) → `price_cents` inteiro > 0.
- **Lotação:** inteiro ≥ 1. Na edição, dentro de `tx` com `SELECT … FOR UPDATE` no evento (o mesmo lock
  que a compra usa, F03), rejeita se `capacity < ocupadas` (R03, R05).
- **Vagas:** `seats(client, event)` → `{occupied, available}`, ocupadas = `count(*)` de ingressos
  `pending`+`confirmed`; `available = 0` se `status='cancelled'`, senão `capacity − occupied` (R05).
  Calculado por contagem, nunca por contador: não há valor que possa divergir.
- **Status:** `draft → published` (`POST /org/events/:id/publish`); `cancelled` é responsabilidade de F06.
  Edição e publicação são recusadas (409) se o evento está cancelado.
- **Gancho da página de gestão:** `manageSections` é um array de funções `async ({req, event}) => html`.
  F05 e F06 registram blocos nele (`manageSections.push(...)`), sem editar o template de F02. A página
  também mostra a mensagem `req.flash` (string) quando uma rota de outra feature renderiza a gestão.
  `renderManage(req, res, event, {status, message})` é exportado para isso.

## Rotas

| Rota | Descrição | Respostas |
|---|---|---|
| `GET /org` | lista dos eventos do organizador logado | 200 |
| `GET /org/events/new` | formulário | 200 |
| `POST /org/events` | `name, startsAt, venue, capacity, price` | 303 `/org/events/:id`; 422 com o erro |
| `GET /org/events/:id` | página de gestão (R04): dados, status, vagas, edição, publicação, seções | 200; 404 se não for do dono |
| `POST /org/events/:id` | edição (mesmos campos) | 303; 422 validação/lotação; 409 cancelado; 404 não é do dono |
| `POST /org/events/:id/publish` | publica rascunho | 303; 409 se não for rascunho; 404 |

A página de gestão exibe o id do evento (`data-event-id`) e o nome.

## Mensagens de erro (422)

"Nome é obrigatório", "Local é obrigatório", "Data de início inválida", "A data de início precisa estar no
futuro", "Lotação deve ser um inteiro maior ou igual a 1", "Preço deve ser maior que zero",
"A lotação não pode ser menor que as vagas ocupadas (N)".

## Testes

`tests/f02-events.test.js`: criação válida/inválida, data passada ao criar e editar, rascunho→publicado,
lotação abaixo das ocupadas (com ingresso inserido direto no banco), isolamento entre A e B (lista e URL
direta), participante bloqueado.
