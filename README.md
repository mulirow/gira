# Gira

Aplicação para gestão e reserva de salas no CAC da UFPE.

## Desenvolvimento local

Use Node.js 24 LTS, npm e um banco PostgreSQL local vazio chamado `gira`.

```bash
npm ci
cp .env.example .env
```

Ajuste `DATABASE_URL` com as credenciais do seu banco. Se a aplicação usar uma conexão com pool externo, configure também `DIRECT_URL` com a conexão direta que o Prisma deve usar nas migrações.

```bash
npm run db:generate
npm run db:migrate
npm run typecheck
npm run lint
```

Para iniciar o Gira com login, configure `BETTER_AUTH_SECRET` com um valor aleatório, que você pode gerar com `openssl rand -base64 32`. Preencha `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` com as credenciais OAuth do projeto no Google Cloud. Cadastre `http://localhost:3000/api/auth/callback/google` como URI de redirecionamento autorizada.

```bash
npm run dev
```

Acesse [localhost:3000](http://localhost:3000) com uma conta institucional da UFPE.
