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

## Desenvolvimento com Node.js

Para usar `npm run dev` com um PostgreSQL próprio, use Node.js 24 LTS e preencha `DATABASE_URL` no `.env`. Se a conexão usar um pool externo, use `DIRECT_URL` para a conexão direta das migrações.

```bash
npm ci
npm run db:generate
npm run db:migrate
npm run dev
```
