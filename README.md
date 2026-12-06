# Gira

Aplicação para gestão e reserva de salas no CAC da UFPE.

## Subir com Docker Compose

Na raiz do projeto, crie o `.env` a partir do modelo.

```bash
test -f .env || cp .env.example .env
```

Gere dois valores com `openssl rand -hex 32`, um para `POSTGRES_PASSWORD` e outro para `BETTER_AUTH_SECRET`. Use uma senha hexadecimal para compor a URL do PostgreSQL. Preencha `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` com as credenciais do projeto no Google Cloud.

```bash
docker compose up --build -d --wait
```

O Compose cria o banco `gira`, aplica as migrações (serviço `migrate`), inicia o backend e, quando ele está saudável, o `web`. O `web` (nginx) serve o frontend e encaminha só `/api/` ao backend, então tudo fica na mesma origem em [localhost:8080](http://localhost:8080). Só o `web` publica porta no host (`127.0.0.1:${APP_PORT:-8080}`); backend, `/docs`, `/openapi.json`, `/health` e o PostgreSQL ficam na rede interna.

### Login com Google

No Google Cloud, cadastre como URI de redirecionamento autorizada:

```
<APP_URL>/api/auth/callback/google
# padrão: http://localhost:8080/api/auth/callback/google
```

Para mudar a porta ou o endereço, ajuste `APP_PORT`, `APP_URL` e a URI no Google Cloud juntos.

### Ambiente e produção

`NODE_ENV` vale `development` por padrão: o cookie de sessão fica sem `Secure` (http). Produção exige `NODE_ENV=production` e `APP_URL` com `https://`; o backend recusa http nesse modo.

**Este `compose.yaml` não vai para produção antes da TASK-012.** Atrás do `web`, o backend ainda não confia no proxy (`trustProxy` desligado), então todos os pedidos chegam com o IP do container e o limite de 10 logins/min vira um balde único para todos os usuários. Serve para desenvolvimento e homologação.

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

## Desenvolvimento local

Use Node.js 24 LTS. O Compose de desenvolvimento sobe só o banco, em `127.0.0.1:${DB_PORT:-5432}`; backend e frontend rodam com `npm run dev`.

```bash
npm ci
docker compose -f compose.dev.yaml up -d --wait   # precisa de POSTGRES_PASSWORD no .env
cp backend/.env.example backend/.env              # ajuste DATABASE_URL e os segredos
npm run db:generate -w backend
npm run db:migrate -w backend
npm run dev -w backend     # API em http://localhost:3333
npm run dev -w frontend    # app em http://localhost:5173 (proxy de /api para o backend)
```

Use `GIRA_API_PROXY_TARGET` para apontar o proxy do Vite para outro backend.

## Testes automatizados

Integração e e2e criam um PostgreSQL descartável com Testcontainers, então o Docker precisa estar ligado.

```bash
npm ci
npm run lint
npm run typecheck
npm test            # unit e integração do backend, testes do frontend
```

O e2e usa Playwright com Chromium. Ele compila o backend, sobe o preview do frontend e cria sessões de teste sem acessar o Google.

```bash
npx playwright install chromium --only-shell
npm run test:e2e
```
