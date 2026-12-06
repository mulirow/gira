# Gira

Aplicação para gestão e reserva de salas no CAC da UFPE.

## Configuração

Toda configuração vem de arquivos `.env`, sem valor padrão no código nem no Compose: se uma chave faltar, o comando falha citando o nome dela. Cada consumidor tem um exemplo pronto para localhost; copie os quatro:

```bash
cp .env.example .env                    # docker compose
cp backend/.env.example backend/.env    # npm run dev e db:migrate do backend
cp frontend/.env.example frontend/.env  # Vite (dev e preview)
cp e2e/.env.example e2e/.env            # Playwright
```

Os `.env` ficam fora do git. Os exemplos já são coerentes entre si; se mudar um valor, mantenha o que precisa bater:

| Valor | Precisa ser igual a |
| --- | --- |
| `POSTGRES_PASSWORD` (raiz) | senha do `DATABASE_URL` (`backend/.env`) |
| `DB_PORT` (raiz) | porta do `DATABASE_URL` (`backend/.env`) |
| `APP_PORT` (raiz) | porta do `APP_URL` (raiz) |
| `GIRA_DEV_PORT` (`frontend/.env`) | porta de `BETTER_AUTH_URL` e `FRONTEND_URL` (`backend/.env`) |
| `PORT` (`backend/.env`) | porta de `GIRA_API_PROXY_TARGET` (`frontend/.env`) |
| `MAILPIT_SMTP_PORT` (raiz) | `SMTP_PORT` (`backend/.env`) |

## Subir com Docker Compose

Com o `.env` da raiz copiado (veja acima):

```bash
docker compose up --build -d --wait
```

O Compose cria o banco `gira`, aplica as migrações (serviço `migrate`), inicia o backend e, quando ele está saudável, o `web`. O `web` (nginx) serve o frontend e encaminha só `/api/` ao backend, então tudo fica na mesma origem, em [localhost:8080](http://localhost:8080) com o exemplo. Só o `web` publica porta no host (`127.0.0.1:APP_PORT`); backend, `/docs`, `/openapi.json`, `/health` e o PostgreSQL ficam na rede interna.

### Login com Google

Os exemplos trazem credenciais de mentira: o app sobe, mas o login Google exige as reais. No Google Cloud, crie o cliente OAuth e cadastre como URI de redirecionamento autorizada:

```
<APP_URL>/api/auth/callback/google
# com o exemplo: http://localhost:8080/api/auth/callback/google
```

Depois ponha o `GOOGLE_CLIENT_ID` e o `GOOGLE_CLIENT_SECRET` reais no `.env` (e, no desenvolvimento local, no `backend/.env`). Para mudar a porta ou o endereço, altere `APP_PORT`, `APP_URL` e a URI no Google Cloud juntos.

### Ambiente e produção

Com `NODE_ENV=development`, o cookie de sessão fica sem `Secure` (http). Produção exige `NODE_ENV=production` e `APP_URL` com `https://`; o backend recusa http nesse modo. Os valores dos exemplos servem só para localhost: em produção troque `BETTER_AUTH_SECRET`, a senha do banco (`POSTGRES_PASSWORD` e `DATABASE_URL`) e as credenciais do Google; o backend não sobe em produção com o segredo `dev-only-…`, a senha `gira_dev_password` ou os placeholders do Google.

O `web` repassa o IP do cliente em `X-Forwarded-For` (sobrescrevendo o que o cliente mandar) e o backend confia só nele (`TRUST_PROXY=uniquelocal`), então o rate limit é por cliente. Este Compose não traz TLS nem o Postgres com role separada: para produção ainda faltam o HTTPS na frente do `web`, os segredos reais e o acesso ao Grafana por túnel SSH (veja Observabilidade).

### Comandos úteis

```bash
docker compose logs -f backend migrate web
docker compose down      # para os serviços e mantém os dados
docker compose down -v   # também apaga o volume do banco
```

### Volume criado pela versão anterior

O volume `postgres-data` e as migrações são os mesmos de antes, então os dados continuam valendo. Se o volume foi criado com outra senha, atualize a do usuário do banco e use a mesma em `POSTGRES_PASSWORD`:

```bash
docker compose up -d --wait db
docker compose exec db psql -U postgres -d gira -c '\password postgres'
```

## E-mail

O backend envia e-mail por SMTP, configurado só pelo `.env` (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` e `MAIL_FROM`). Nos exemplos o destino é o Mailpit, um coletor que guarda tudo em memória sem enviar nada para fora. Veja as mensagens em `http://localhost:<MAILPIT_UI_PORT>` ([localhost:8025](http://localhost:8025) com o exemplo). No Compose completo o SMTP do Mailpit fica só na rede interna; no `compose.dev.yaml` ele também escuta em `127.0.0.1:MAILPIT_SMTP_PORT`.

Para conferir a configuração, envie um e-mail de teste (use um endereço seu):

```bash
npm run mail:test -w backend -- --to voce@ufpe.br    # desenvolvimento local
docker compose exec backend node backend/dist/cli/send-test-mail.js --to voce@ufpe.br    # Docker
```

**O Mailpit não entra em ambiente com usuários reais:** não tem autenticação e, quando houver links de verificação e redefinição de senha, qualquer pessoa com acesso ao host leria esses tokens. Em produção troque todos os `SMTP_*` e o `MAIL_FROM` por um servidor real, com usuário e senha e TLS (`SMTP_SECURE=true` ou STARTTLS); o backend recusa os valores de exemplo (host `mailpit`/`localhost`, `MAIL_FROM` com `.local`) com `NODE_ENV=production`. A escolha do provedor SMTP está pendente (pergunta 16).

## Desenvolvimento local

Use Node.js 24 LTS. O Compose de desenvolvimento sobe o banco (`127.0.0.1:DB_PORT`) e o Mailpit; backend e frontend rodam com `npm run dev`. Copie os `.env` (veja Configuração) e rode:

```bash
npm ci
docker compose -f compose.dev.yaml up -d --wait
npm run db:generate -w backend
npm run db:migrate -w backend
npm run dev -w backend     # API em http://localhost:3333
npm run dev -w frontend    # app em http://localhost:5173 (proxy de /api para o backend)
```

O app fica em [localhost:5173](http://localhost:5173); `/api/me` sem login responde 401. Para usar o Vite com outro backend, mude `GIRA_API_PROXY_TARGET` no `frontend/.env`.

## Primeiro administrador

Ninguém começa como administrador. Depois que a pessoa entrou uma vez no Gira com a conta institucional (e-mail verificado, `@ufpe.br` ou `@cin.ufpe.br`), quem opera o servidor a promove por um comando, **uma única vez**: o banco guarda um marcador e, depois dele, o comando recusa qualquer outra execução. Os admins seguintes são concedidos por um admin.

```bash
# desenvolvimento
npm run admin:bootstrap -w backend -- --email nome@ufpe.br

# Docker Compose
docker compose exec backend node backend/dist/cli/bootstrap-admin.js --email nome@ufpe.br
```

Saída 0: promovido. Saída 1: recusado (já definido, usuário não encontrado ou e-mail fora dos domínios). Saída 2: uso inválido. O comando não tem rota HTTP: só roda com acesso ao terminal do servidor ou do container. Rode como o usuário `node`, sem `-u root`.

Se todos os admins saírem, o comando **não** reabre. Recupere direto no banco, para o e-mail de quem deve voltar:

```bash
docker compose exec db psql -U postgres -d gira -c "UPDATE \"User\" SET \"isAdmin\" = true WHERE \"email\" = 'nome@ufpe.br'"
```

Nunca rode `DELETE FROM "AdminBootstrap"`: isso reabriria o comando para qualquer pessoa com shell no container.

## Testes automatizados

Integração e e2e criam um PostgreSQL descartável com Testcontainers, então o Docker precisa estar ligado.

```bash
npm ci
npm run lint
npm run typecheck
npm test            # unit e integração do backend, testes do frontend
```

O e2e usa Playwright com Chromium e lê as portas de `e2e/.env`. Ele compila o backend, sobe o preview do frontend e cria sessões de teste sem acessar o Google.

```bash
npx playwright install chromium --only-shell
npm run test:e2e
```

## Observabilidade

Sobe junto com o app: `docker compose up --build -d --wait` já inclui Prometheus, Loki, Grafana Alloy, Grafana e um proxy somente leitura do Docker (`--profile observability` não é mais necessário; se for passado, não muda nada).

O Grafana abre em `http://localhost:<GRAFANA_PORT>` ([localhost:3000](http://localhost:3000) com o exemplo), só em `127.0.0.1`, com o usuário `admin` e a senha de `GRAFANA_ADMIN_PASSWORD`. O dashboard **Gira — visão geral** já vem provisionado, com: requisições por segundo; latência p50 e p95 por rota; taxa de 4xx e 5xx por rota; reservas por ação (por hora); 429 por rota de autenticação; negações de autorização; memória e CPU do processo; e os logs do backend com nível `warn` ou pior. Os logs do Loki têm os rótulos `service`, `env` e `level`; filtre por `requestId` no texto (`{service="backend"} |= "<requestId>"`), nunca como rótulo.

- O Prometheus raspa `backend:3333/metrics` a cada 15 s. O `/metrics` só existe na rede interna: o `web` nunca o encaminha. Prometheus e Loki guardam **7 dias** e não publicam porta.
- O Alloy lê os logs só de `backend` e `web` (nunca do banco, do Mailpit nem da própria stack) pelo `docker-api`, um proxy de leitura do socket do Docker: só o `docker-api` monta o socket, e o Alloy roda sem root, sem socket e sem capacidades.
- **Consumo medido** (`docker stats --no-stream`, app ocioso): a stack de observabilidade soma cerca de 510 MiB (Grafana ~200, Loki ~150, Prometheus ~90, Alloy ~40, proxy ~25); app, banco e Mailpit somam cerca de 135 MiB. Total em torno de 650 MiB. Meça de novo no seu servidor.

### Em produção

Só o `web` e o Grafana publicam porta, ambos em `127.0.0.1`. Para abrir o Grafana, use um túnel SSH (nunca publique a porta):

```bash
ssh -L 3000:127.0.0.1:<GRAFANA_PORT> <usuario>@<servidor>   # depois abra http://localhost:3000
```

Com `NODE_ENV=production`, o serviço `config-check` impede a subida do Grafana se `GRAFANA_ADMIN_PASSWORD` tiver menos de 12 caracteres, for `admin` ou começar com `dev-only-`. Atenção: a senha só vale na criação do volume `grafana-data`; um volume criado em desenvolvimento mantém a senha antiga. Troque na primeira subida em produção usando um volume novo, ou depois com (digite a senha quando pedido, sem passá-la na linha de comando):

```bash
docker compose exec grafana grafana cli admin reset-admin-password --password-from-stdin
```

O proxy `docker-api` ainda permite ler `GET /containers/*` (inclusive o `inspect`, que mostra as variáveis de ambiente dos containers): quem dominar o Alloy lê segredos, mas não controla o host. Veja `docs/architecture.md` §15. Os logs guardam IP de cliente (access log do `web`) e `userId` por 7 dias, para segurança e operação.

## Integração contínua

O GitHub Actions (`.github/workflows/ci.yml`) roda em todo push e pull request para `dev` e `main` (e manualmente, por `workflow_dispatch`). Nada é publicado e nenhum segredo é usado: tudo vem dos `.env.example`. Os cinco jobs rodam em paralelo; para reproduzir um deles na sua máquina, a partir da raiz, depois de `npm ci`:

| Job | O que faz | Local |
| --- | --- | --- |
| `checks` | lint, typecheck, contrato OpenAPI sincronizado e `npm audit` (só relatório) | `npm run db:generate -w backend && npm run lint && npm run typecheck`; contrato: `npm run openapi:export -w backend && npm run api:generate -w frontend && git diff --exit-code backend/openapi.json frontend/src/api/schema.d.ts` |
| `backend` | unit e integração (Testcontainers, precisa de Docker) | `npm run test -w backend` |
| `frontend` | testes e build | `npm run test -w frontend && npm run build -w frontend` |
| `e2e` | Playwright em mobile, desktop e exclusive, com Postgres e Mailpit descartáveis | `npx playwright install chromium && cp e2e/.env.example e2e/.env && npm run test:e2e` |
| `docker` | valida os dois composes e constrói as imagens `backend`, `migrate` e `web` | `cp .env.example .env && docker compose config -q && docker build --target web .` (idem `backend` e `migrate`) |

Se o job `checks` falhar no contrato, rode os dois comandos de geração e faça commit de `backend/openapi.json` e `frontend/src/api/schema.d.ts`. Em falha do `e2e`, o relatório do Playwright fica como artefato por 7 dias.
