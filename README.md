# Gira

Aplicação para gestão e reserva de salas no CAC da UFPE.

## Subir com Docker Compose

Na raiz do projeto, crie o `.env` a partir do modelo.

```bash
test -f .env || cp .env.example .env
```

Gere dois valores com `openssl rand -hex 32`, um para `POSTGRES_PASSWORD` e outro para `BETTER_AUTH_SECRET`. Use uma senha hexadecimal para compor a URL do PostgreSQL. Preencha `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` com as credenciais do projeto no Google Cloud. Cadastre `http://localhost:3000/api/auth/callback/google` como URI de redirecionamento autorizada.

```bash
docker compose up --build -d --wait
```

O Compose cria o banco `gira`, executa as migrações do Prisma e inicia o Next.js após a conclusão delas. A aplicação fica em [localhost:3000](http://localhost:3000). O PostgreSQL fica na rede interna do Compose, sem porta publicada no host. Para usar outra porta na aplicação, ajuste `GIRA_APP_PORT`, `BETTER_AUTH_URL` e a URI no Google Cloud.

Use `docker compose logs -f app` para acompanhar a aplicação e `docker compose down` para parar os serviços. O volume mantém os dados entre subidas.

Se você já criou o volume do Gira com a configuração anterior, atualize a senha do usuário do banco antes de iniciar a aplicação. Execute os comandos abaixo e informe a senha definida em `POSTGRES_PASSWORD` quando solicitado.

```bash
docker compose up -d --wait db
docker compose exec db psql -U postgres -d gira -c '\password postgres'
```

## Backend novo com Docker

Para desenvolvimento local. O Compose sobe o backend com `NODE_ENV=development` (http, `/docs` aberto). Ele usa o mesmo `.env`, e as variáveis opcionais `GIRA_BACKEND_*` e `GIRA_FRONTEND_URL` estão no `.env.example`. Cadastre `http://localhost:3333/api/auth/callback/google` como URI de redirecionamento no Google Cloud.

```bash
docker compose up -d --wait backend
```

O comando sobe o banco, aplica as migrações e inicia o backend em [localhost:3333](http://localhost:3333).

```bash
curl localhost:3333/health/ready
# documentação interativa: http://localhost:3333/docs
docker compose logs -f backend migrate
docker compose down      # para os serviços e mantém os dados
docker compose down -v   # também apaga o volume do banco
```

O backend e o Next compartilham `BETTER_AUTH_SECRET` e o banco, então uma sessão de um vale no outro (aceitável só em desenvolvimento; some com a remoção do Next). Não reaproveite esse `.env` em produção. Em produção use `NODE_ENV=production`, `https://` em `GIRA_BACKEND_URL` e `GIRA_FRONTEND_URL` e a URI do Google com https.

## Desenvolvimento com Node.js

Para usar `npm run dev` com um PostgreSQL próprio, use Node.js 24 LTS e preencha `DATABASE_URL` no `.env`. Se a conexão usar um pool externo, use `DIRECT_URL` para a conexão direta das migrações.

```bash
npm ci
npm run db:generate
npm run db:migrate
npm run dev
```

## Testes automatizados

Instale o Chromium do Playwright uma vez e rode a suíte com o Docker ligado.

```bash
npm ci
npx playwright install chromium --only-shell
npm test
```

Os scripts `npm run test:unit`, `npm run test:integration` e `npm run test:e2e` também funcionam separadamente. Integração e e2e criam um PostgreSQL descartável, aplicam as migrações e removem o banco ao terminar. O e2e compila o Next.js, inicia a aplicação na porta local 3130 e cria sessões de teste sem acessar o Google.
