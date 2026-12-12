# F01 — Contrato de avaliação

## Pré-requisitos

- Linux/macOS (ou Git Bash/WSL), Docker com Compose v2, Git, Node.js LTS, `curl`.
- Porta 3000 livre. Na raiz do repositório:

```bash
WEB=http://localhost:3000
```

## Itens

| Item | Como verificar | Esperado |
|---|---|---|
| C01 | Clonar o commit avaliado numa pasta vazia; `npm run up` | termina com exit 0, sem outro passo; `curl -s -o /dev/null -w '%{http_code}' $WEB/health` → `200` |
| C02 | Login de cada conta da seed: `curl -s -o /dev/null -w '%{http_code} %{redirect_url}' -d 'email=organizador.a@catraca.dev&password=catraca123' $WEB/login` (repetir para `organizador.b@…` e `participante@…`) | `303 …/org`, `303 …/org`, `303 …/` |
| C03 | Login com senha errada | `401` |
| C04 | Cadastro: `curl -s -c p.txt -o /dev/null -w '%{http_code}' --data-urlencode name=Teste --data-urlencode email=novo$RANDOM@example.com --data-urlencode password=segredo1 $WEB/signup`; depois `curl -s -b p.txt $WEB/login` | `303`; a barra de navegação mostra o nome e "Sair" |
| C05 | Cadastro com e-mail já existente (`participante@catraca.dev`) | `422` e a página mostra "E-mail já cadastrado" |
| C06 | Logout: `curl -s -b p.txt -c p.txt -X POST $WEB/logout` ; antes e depois dele, `curl -s -b p.txt -o /dev/null -w '%{http_code} %{redirect_url}' $WEB/org` | antes: `403` (sessão de participante); logout `303`; depois: `303 …/login` (a sessão não autentica mais) |
| C07 | Visitante em `/org`: `curl -s -o /dev/null -w '%{http_code}' $WEB/org` | `303` para `/login` |
| C08 | Participante da seed logado em `/org` | `403`, corpo com "Acesso restrito" e sem lista de eventos |
| C09 | `npm run down`; `docker ps --filter name=catraca` e `curl -s -m 2 $WEB/health` | nenhum container listado; curl falha (sem resposta) |
| C10 | `npm run up` de novo e login do organizador A (C02) | sobe sem erro (seed reaplicada); login `303` |
| C11 | `npm run gates` | exit 0; a saída lista testes `node:test` com `fail 0` |
| C12 | `grep -n GATEWAY compose.yaml` e ausência de qualquer chave de pagamento | modo simulado por padrão; nenhuma variável de chave de pagamento |
| C13 | `AGENTS.md` na raiz contém os comandos `npm run up`, `npm run down`, `npm run gates` e o mapa dos artefatos; `CLAUDE.md` aponta para `AGENTS.md` | presente |

## Mapeamento critério → itens

| Critério do PRD | Itens |
|---|---|
| F01-01 | C01 |
| F01-02 | C09, C10 |
| F01-03 | C02, C03 |
| F01-04 | C04, C05, C06 |
| F01-05 | C07, C08 |
| F01-06 | C11, C12, C13 |
