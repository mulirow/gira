# Arquitetura do Gira — decisões duradouras

Cada decisão tem **Decisão**, **Motivo** e **Onde** (arquivo ou teste que a garante). Estrutura de pastas e nomes: papel do Backend (seção "Estrutura e nomes"). Este documento não guarda segredos, hosts internos nem valores de `.env`; exemplos usam só placeholders.

## 1. Monorepo com npm workspaces; Prisma em `backend/`
- **Decisão:** a raiz é um workspace npm (`backend`, `frontend`, e depois `e2e`). Schema e migrações ficam em `backend/prisma/`; o client é gerado em `backend/src/generated/prisma` (generator `backend`, ESM). O app Next antigo foi removido.
- **Motivo:** o backend é o único dono do banco; um schema só, ao lado de quem o usa. As migrações mantiveram os nomes de pasta, então um banco criado pela versão anterior não precisa de migração nova.
- **Onde:** `package.json` (`workspaces`), `backend/prisma/schema.prisma`, `backend/prisma.config.ts`, script `db:generate` do backend. O client gerado (`backend/src/generated/`) é ignorado pelo git.

## 2. Camadas e dependências permitidas
- **Decisão:** routes → controllers → services → repositories. Prisma só em repositories. Services e policies não importam Fastify, Prisma, pg, zod, better-auth nem `schemas/`, e não importam de `repositories/` (nem tipos). Controllers não importam de `repositories/` nem do Prisma. Tipos usados por mais de uma camada ficam em `domain/`, que não importa de nenhuma outra camada. Rotas autenticadas usam `onRequest: app.requireAuth`.
- **Motivo:** regra de negócio testável com repositórios falsos e sem acoplamento ao framework ou ao banco.
- **Onde:** `backend/eslint.config.mjs` (`no-restricted-imports`), `tests/unit/architecture-lint.test.ts` (roda o ESLint real em snippets), `tests/unit/file-naming.test.ts` (nomes por camada). Detalhes no papel do Backend.

## 3. Contrato HTTP
- **Decisão:** zod em `schemas/` é a fonte do contrato; o OpenAPI é gerado dos schemas. Todo erro usa `ErrorResponse` (`code`, `message`, `details?`). Códigos em MAIÚSCULAS; mensagens em português que não ecoam a entrada do cliente.
- **Motivo:** uma fonte única para validação, documentação e o cliente tipado do frontend; mensagens que repetem a entrada vazam dados e facilitam injeção em logs/UI.
- **Onde:** `schemas/common.ts` (`errorResponseSchema`), `plugins/openapi.ts`, `plugins/error-handler.ts`; testes `openapi.test.ts`, `errors.test.ts`, `response-schemas.test.ts`.

## 4. Erros de domínio
- **Decisão:** repositories devolvem `Outcome<T, Motivo>` para falhas esperadas (nome repetido, arquivada, não encontrada); o service converte o motivo em `DomainError` (código + status). Um único error handler monta a resposta. Erros 5xx saem sempre com mensagem genérica; o log guarda só nome e código da causa.
- **Motivo:** falha esperada não é exceção, e mensagens internas (driver, SQL, conexão) não podem chegar ao cliente.
- **Onde:** `domain/outcome.ts`, `lib/errors.ts`, `services/coordination-service.ts`, `plugins/error-handler.ts`; testes `coordination-service.test.ts`, `errors.test.ts`, `security.test.ts`.

## 5. Autenticação
- **Decisão:**
  - better-auth em `/api/auth`, com login Google e com e-mail e senha. Domínios exatos `ufpe.br` e `cin.ufpe.br` (sem `endsWith`), e-mail verificado e claim `hd` do Google validada no servidor.
  - A política roda em todo login (`mapProfileToUser`; perfil recusado devolve `email: null` e o better-auth redireciona para `errorCallbackURL`, sem criar usuário, conta ou sessão) e de novo em `user.create.before`.
  - `disableIdTokenSignIn` e `disabledPaths`: `/link-social`, `/unlink-account`, `/update-user`, `/change-email`, `/delete-user`, `/get-access-token`, `/refresh-token`, `/account-info`, `/forget-password`, `/request-password-reset`, `/reset-password` (até a TASK-021). `/reset-password/:token` é recusado no `hooks.before`, porque `disabledPaths` compara o caminho concreto.
  - **E-mail e senha (TASK-020):** `requireEmailVerification`, senha de 12 a 128 caracteres, `autoSignIn: false`, hash scrypt do better-auth. O `Mailer` (TASK-019) entra em `createAuth`; o envio não é aguardado (falha vira `mail.failed`) e cada destinatário recebe no máximo 3 e-mails por 10 min de cada tipo (memória, 1 instância). Link de verificação vale 1 h; `callbackURL` só relativo.
  - **Domínio:** `user.create.before` checa só o domínio exato (`normalizeInstitutionalDomainEmail`); o e-mail verificado do Google segue exigido no `mapProfileToUser`. O `hooks.before` recusa com 400 domínio, nome (2–100, uma linha) e senha inválidos antes do better-auth: um 403 do hook de criação viraria a resposta genérica de "já existe". O cadastro não aceita `image`.
  - **Sem enumeração:** `/sign-up/email` responde sempre 200 `{ status: true }` (hook `after` troca o corpo). Com e-mail existente nada muda (nem senha, nome ou verificação) e o dono recebe "Você já tem conta". `/send-verification-email` responde sempre 200; login com e-mail inexistente ou senha errada dá o mesmo 401. Conta não verificada com a senha certa → 403 `EMAIL_NOT_VERIFIED` e reenvio.
  - **Google + senha:** `accountLinking` ligado só para `google` (`requireLocalEmailVerified: false`, porque a credencial não verificada é descartada antes). No callback, se a conta do e-mail não está verificada, o `mapProfileToUser` apaga a credencial de senha, troca `name` e `image` pelos do Google e revoga todas as sessões, tudo antes de vincular.
  - `/change-password` exige sessão e a senha atual; o hook força `revokeOtherSessions`.
  - Força bruta além do IP: 10 falhas (401) por e-mail em 15 min bloqueiam `/sign-in/email` com 429, igual para e-mail existente e inexistente (memória; login com sucesso zera). `/change-password` 5/10 min. `auth.password_changed` loga só `userId`.
  - Superfície: `disabledPaths` também cobre `/verify-password`, `/update-session`, `/delete-user/callback`, `/list-sessions`, `/revoke-session(s)`, `/revoke-other-sessions`, `/list-accounts` (sem uso no Gira; alguns devolvem token de sessão no corpo). `auth-password.test.ts` compara as rotas do `auth.api` com uma allowlist explícita e exige zero plugins: rota nova do better-auth quebra o CI.
  - Link de verificação: leva o `callbackURL` relativo do pedido (sign-up, reenvio no sign-in, `/send-verification-email`), padrão `/login?verified=1`. Link já usado (e-mail já verificado) redireciona com `error=INVALID_TOKEN`, o mesmo erro de um token inválido (a assinatura não é lida no hook, então nada denuncia se um e-mail está verificado); expirado → `error=TOKEN_EXPIRED`.
  - Rate limit: `/sign-in/email` 10/min, `/sign-up/email` 5/10 min, `/send-verification-email` 3/10 min, `/verify-email` 10/min (por IP, memória).
  - Sessão lida do banco a cada requisição (sem cache de cookie): logout e revogação valem na hora. `isAdmin` também é lido a cada requisição.
  - Tokens OAuth: `encryptOAuthTokens` cifra access e refresh token; o `idToken` não é gravado (o better-auth não o cifra e nada o usa). A cifra usa `BETTER_AUTH_SECRET`: trocar o segredo derruba as sessões e deixa os tokens gravados ilegíveis (o Gira não os usa).
  - Rate limit de 10/min em `/sign-in/social` e `/callback/*`, com storage em memória (vale para 1 instância). O IP vem de `x-gira-client-ip`, que a ponte regrava a partir de `request.ip` depois de remover `x-forwarded-for`, `x-real-ip` e o próprio header.
  - Segredos só por variável de ambiente. `env.ts` falha citando só o nome da chave, nunca o valor. `backend/.env` é ignorado pelo `.env*` do `.gitignore` da raiz; `backend/.env.example` só tem placeholders.
  - Primeiro administrador: comando `admin:bootstrap` (`cli/bootstrap-admin.ts`), sem rota HTTP, que roda uma única vez. A tabela `AdminBootstrap` tem uma linha (`id = 1`, PK + `CHECK`) e nunca é apagada pelo app. O insert do marcador é o primeiro comando da transação e a promoção vem depois, na mesma transação; sem usuário verificado o repositório lança um erro sentinela para desfazer o marcador (devolver um valor commitaria). A migração cria o marcador com o admin mais antigo, se existir. Só promove usuário existente, verificado e de domínio exato; e-mail nunca vai para log nem para mensagem.
  - Administradores (tela `/admin/users`): só admin concede ou revoga, e o sistema nunca fica com zero admins. A revogação roda numa transação que trava as linhas de admin em ordem fixa (`SELECT id FROM "User" WHERE "isAdmin" ORDER BY id FOR UPDATE`), conta e só então atualiza; duas revogações simultâneas dos 2 últimos admins resultam em exatamente uma (a outra recebe 409 `LAST_ADMIN`, e um deadlock ou conflito de escrita também vira `LAST_ADMIN`, nunca 500). Conceder e revogar são idempotentes (200 sem mudança e sem log). Só um usuário existente, com e-mail verificado e institucional pode ser promovido; qualquer outro é 404 `USER_NOT_FOUND`, igual a inexistente. A autorização vem antes de tudo, então não admin recebe 403 mesmo para alvo inexistente. Respostas com e-mail levam `Cache-Control: private, no-store`; logs `admin.granted`, `admin.revoked` (só com mudança) e `admin.revoke_refused` levam só ids.
- **Motivo:** conta institucional é o único critério de acesso; qualquer caminho que aceite outra identidade, ou que troque dados do usuário, quebra isso. Sem o comando, o primeiro admin exigiria SQL manual; o marcador no banco impede que o comando vire uma porta permanente para quem tem shell.
- **Onde:** `lib/auth.ts`, `lib/auth-emails.ts`, `policies/institutional-account-policy.ts`, `plugins/auth.ts`, `config/env.ts`; testes `auth.test.ts` (login, recusas, tokens, paths desligados, log sem dados), `institutional-account-policy.test.ts`, `auth-rate-limit.test.ts`, `auth-password.test.ts`, `auth-emails.test.ts`, `env.test.ts`, `me.test.ts` (sessão revogada → 401); `cli/bootstrap-admin.ts`, `services/admin-bootstrap-service.ts`, `repositories/admin-bootstrap-repository.ts`, migração `20261206000000_admin_bootstrap`, testes `admin-bootstrap.test.ts`, `admin-bootstrap-service.test.ts`, `bootstrap-admin-cli.test.ts`; `services/admin-service.ts`, `repositories/admin-repository.ts`, `routes/admin-users.ts`, testes `admin-users.test.ts`, `admin-service.test.ts`.

## 6. CSRF e origem
- **Decisão:**
  - A checagem vale para todo método não seguro em qualquer rota, não só sob `/api`. Fora de `/api/auth`, `Origin` é obrigatório e precisa estar em {origem de `FRONTEND_URL`, origem de `BETTER_AUTH_URL`}. Em `/api/auth`, `Origin` presente e não confiável → 403; `Origin` ausente fica com o better-auth.
  - `disableOriginCheck` e `disableCSRFCheck` são `false` explícitos (com `NODE_ENV=test` o better-auth os desliga por padrão).
  - Só entra corpo `application/json`: o parser `text/plain` é removido (formulário cross-site não passa; resposta 415).
  - Cookie de sessão `HttpOnly; SameSite=Lax; Path=/`, sem `Domain`. Em produção, `Secure` com prefixo `__Secure-` (`useSecureCookies`), e `env.ts` exige `https://` em `BETTER_AUTH_URL` e `FRONTEND_URL`.
  - O frontend e a API ficam na mesma origem: o container `web` (nginx, `infra/web/nginx.conf`) serve `frontend/dist` e faz proxy só de `/api/` para o backend, repassando `Host` e `Origin` sem alterar. Só o `web` publica porta; backend, `/docs`, `/openapi.json` e `/health` ficam na rede interna.
  - Cabeçalhos do `web` em toda resposta (também 404 e `/api/`): CSP `default-src 'self'; img-src 'self' https://lh3.googleusercontent.com; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` (sem inline nem CDN; o avatar do Google usa `referrerPolicy="no-referrer"`), `X-Content-Type-Options: nosniff` e `Referrer-Policy: no-referrer`. `index.html` com `no-cache`, assets com hash `immutable`.
  - `trustProxy` desligado até a TASK-012.
- **Motivo:** `*.ufpe.br` é same-site, então `SameSite` sozinho não basta; daí a checagem de `Origin`. Sem `trustProxy`, `request.ip` é o do socket e não pode ser forjado por header.
- **Onde:** `plugins/auth.ts` (`registerCsrfProtection`, `registerAuth`), `lib/auth.ts`, `app.ts` (`trustProxy`); testes `csrf.test.ts`, `auth.test.ts` (origem não confiável, atributos do cookie, cookie de produção), `env.test.ts` (https em produção).

## 7. Logs
- **Decisão:** pino em JSON, com `requestId` (aceita `x-request-id` válido, senão gera), `userId` interno depois da autenticação e a query string fora do log. `redact` de cookie, authorization e set-cookie. Eventos `<domínio>.<ação>` (ex.: `coordination.created`, `coordination.manager_assigned`) só depois do sucesso, com ids, e `authz.denied` nas negações. Sem nome, e-mail, tokens, cookies nem query string; o IP do cliente (`remoteAddress`) é registrado de propósito, para investigação de abuso, e é dado pessoal pela LGPD. O logger do better-auth vai para o pino em `warn` ou acima, só com a mensagem (sem argumentos).
- **Motivo:** rastrear uma ação sem guardar dados pessoais além do necessário.
- **Onde:** `lib/logger.ts` (`buildLoggerOptions`, `serializeRequest`, `genRequestId`), `lib/auth.ts` (logger), controllers; testes `logger.test.ts`, `auth.test.ts` (login completo sem e-mail, code, state, cookies nem id_token no log), `admin-coordinations.test.ts` (auditoria).

## 8. Integridade no banco
- **Decisão:** no Postgres, exclusion constraint `Booking_no_overlap` (reservas `PENDING` ou `APPROVED` do mesmo recurso não se sobrepõem no intervalo `[)`; `REJECTED` e `CANCELED` liberam o horário) e CHECK `Booking_valid_period` (`endsAt > startsAt`). Arquivar e excluir coordenação usam `SELECT ... FOR UPDATE`; atribuir gestor usa `FOR SHARE` (não corre com arquivar). Timeouts: `statement_timeout` e `query_timeout` de 10 s, `idle_in_transaction_session_timeout` de 15 s, e transações com `timeout` de 5 s e `maxWait` de 2 s.
- **Motivo:** a regra "sem conflito" e as corridas entre admins não podem depender só do código da aplicação; um pedido travado não pode segurar lock indefinidamente.
- **Onde:** `prisma/migrations/20261203000000_booking_no_overlap/`, `repositories/coordination-repository.ts`, `repositories/prisma-client.ts`, `repositories/prisma-errors.ts`; testes `booking-constraints.test.ts`, `database-timeout.test.ts`, `admin-coordinations.test.ts`.

### Pedido de reserva com vários dias
- **Decisão:**
  - `Booking` é o pedido (mesmo id e mesmas rotas); `startsAt`/`endsAt` dele são o intervalo total. Cada dia é uma linha de `BookingSlot` (1 a 31, em ordem) com `resourceId`, intervalo e uma cópia do `status` do pedido.
  - A exclusion constraint `Booking_no_overlap` (mesmo nome e regra) vive em `BookingSlot`, com CHECK `BookingSlot_valid_period`; `Booking` mantém só `Booking_valid_period`. Por isso `isBookingOverlapViolation` não mudou.
  - A cópia do status existe porque a constraint só enxerga a própria tabela: `transition` é o único código que escreve `Booking.status`. Faz o `updateMany` condicional do pedido e, só se `count = 1`, o `updateMany` dos slots, na mesma transação.
  - `create` insere o pedido e os slots em ordem crescente numa transação (FOR SHARE da sala). Violação de overlap, deadlock ou conflito de escrita (`40P01`, `40001`, `P2034`) desfaz tudo e vira 409 `BOOKING_CONFLICT` com `details.day`.
  - Regras do dia em `domain/booking-days.ts`, no fuso fixo `America/Recife` (`Intl`, sem biblioteca): cada dia começa e termina no mesmo dia local (término 00:00 do dia seguinte vale 24:00), os dias são consecutivos e o 1º começa no futuro. A conversão é feita pelo instante, nunca pelo offset escrito pelo cliente. Reservas antigas que atravessam a meia-noite viram 1 slot e continuam válidas.
  - `DomainError.details` (só `day` ou `dayIndex`) chega ao `ErrorResponse` apenas em erros < 500, nunca de causa Prisma.
- **Motivo:** reservar atravessando a meia-noite (seg 22:00–24:00 + ter 00:00–01:00) e aprovar ou cancelar o pedido inteiro, sem perder a garantia do banco contra conflito.
- **Onde:** `prisma/migrations/20261207000000_booking_slots/` (cria a tabela, copia os dados e só depois troca a constraint), `domain/booking-days.ts`, `repositories/booking-repository.ts`, `services/booking-service.ts`; testes `booking-days.test.ts`, `booking-constraints.test.ts`, `booking-slots-migration.test.ts`, `bookings.test.ts`.

## 9. Limites de entrada
- **Decisão:** `bodyLimit` de 64 KiB e `maxParamLength` de 128, igual ao máximo do `idSchema` (charset fechado `[A-Za-z0-9_-]`). `strictObject` é convenção das entradas (hoje em `schemas/coordinations.ts`), não um mecanismo global; as saídas usam `z.object` e, por isso, descartam campos fora do contrato. Nomes e buscas usam `VISIBLE_TEXT`, que recusa caracteres de controle e invisíveis (`\p{Cc}\p{Cf}`). Rotas autenticadas validam só depois do `onRequest`: anônimo recebe 401, nunca 400.
- **Motivo:** impedir ids com `/`, `..` ou `\u0000`, mass assignment e saída com campo a mais; não deixar o schema servir de oráculo para quem não tem sessão.
- **Onde:** `app.ts` (`bodyLimit`, `maxParamLength`), `schemas/common.ts`, `schemas/coordinations.ts`; testes `errors.test.ts` (413), `coordination-schemas.test.ts`, `admin-coordinations.test.ts` (tamanho de id, anônimo → 401 com entrada inválida, ids com `.`/`%00`), `me.test.ts`. A garantia de `strictObject` é por rota, nos testes de cada domínio.

## 10. Testes
- **Decisão:** unit com repositórios falsos e `now` injetado; integração com Testcontainers (`postgres:16`, migrações reais) e `app.inject`; um banco compartilhado, limpo por `resetDatabase`, sem paralelismo de arquivos (`fileParallelism: false`). Sessões de teste só em `tests/support/` (nunca em `src/`).
- **Motivo:** regra de negócio rápida de testar e rotas testadas contra o banco real, onde estão as constraints e os locks.
- **Onde:** `backend/vitest.config.ts` (projetos `unit` e `integration`), `tests/support/global-setup.ts`, `tests/support/database.ts`, `tests/support/auth.ts`, `tests/unit/coordination-service.test.ts`.

## 11. Configuração só por .env, sem padrão
- **Decisão:** nenhum valor padrão no código nem no compose. Portas no host, URLs, modo, log e segredos vêm de um `.env` por consumidor: raiz (`docker compose`), `backend/` (`npm run dev`, `db:migrate`), `frontend/` (Vite dev e preview) e `e2e/` (Playwright). Chave ausente falha citando só o nome. Cada `.env.example` é completo, coerente com os outros e roda em localhost; os comentários dizem o que precisa bater (senha e porta do banco, `PORT` × `GIRA_API_PROXY_TARGET`, `GIRA_DEV_PORT` × `BETTER_AUTH_URL`).
  - **Guarda de produção:** com `NODE_ENV=production`, `env.ts` recusa `BETTER_AUTH_SECRET` com prefixo `dev-only-`, os placeholders do Google (`seu-client-id…`, `seu-client-secret`) e `DATABASE_URL` com a senha `gira_dev_password`; o erro cita só a chave. Os exemplos servem apenas para localhost.
  - **Bind fixo:** o compose publica sempre em `127.0.0.1:${APP_PORT}` e `127.0.0.1:${DB_PORT}`; o `.env` escolhe a porta, nunca o endereço. O Vite não lê host do env. Portas internas dos containers (nginx 8080, backend 3333, db 5432) ficam fixas no compose.
  - **Sem vazamento ao bundle:** o Vite lê `GIRA_*` só no `vite.config.ts` (`loadEnv`), com `envPrefix` `VITE_`.
- **Motivo:** um padrão no código esconde a configuração real e pode subir um ambiente inseguro sem ninguém notar (host aberto, segredo conhecido). Com tudo no `.env`, copiar o exemplo basta para testar e esquecer uma chave dá erro claro.
- **Onde:** `backend/src/config/env.ts` e `backend/prisma.config.ts` (carrega só `backend/.env`, sem sobrescrever o ambiente), `frontend/vite.config.ts`, `e2e/support/env.ts`, `compose.yaml`, `compose.dev.yaml`, os quatro `.env.example`; testes `env.test.ts` e `security.test.ts`.

## 12. E-mail por SMTP
- **Decisão:**
  - A porta `Mailer` (`{ to, subject, text }`) fica em `domain/mail.ts`; o adaptador `createSmtpMailer` (nodemailer) fica só em `lib/smtp-mailer.ts` e é injetado. Nenhum service importa nodemailer.
  - Configuração só pelo `.env`, sem padrão: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`. Usuário e senha vazios juntos = sem autenticação (Mailpit); um só vazio é erro.
  - Em `production` o `env.ts` exige usuário e senha e recusa host `mailpit`/`localhost`/`127.0.0.1`/`::1` e remetente `.local`/`.test`; o adaptador exige TLS (`SMTP_SECURE=true` ou `requireTLS`), com `tls.minVersion` TLSv1.2, e nunca usa `ignoreTLS` nem certificado sem verificação. O erro cita só a chave.
  - Destinatário: um único endereço, passado ao nodemailer como objeto `{ name: "", address }` (nunca como string, que seria reanalisada); assunto em linha única até 200 caracteres; só corpo `text`; sem `headers`, `cc`, `bcc` nem anexos. Violação falha antes de abrir conexão.
  - Timeouts de 5 s (conexão), 5 s (saudação) e 10 s (socket), sem pool. `logger` e `debug` do transporte desligados (imprimiriam o `AUTH` e o `RCPT TO`).
  - Logs `mail.sent` (`messageId`) e `mail.failed` (`code`); nunca destinatário, assunto, corpo, credenciais nem a resposta do servidor. O erro de envio vira `MailDeliveryError` com mensagem fixa e só o `code`.
  - O comando `mail:test` (`cli/send-test-mail.ts`) confere a configuração; é do operador, sem rota.
- **Motivo:** a verificação de e-mail e a recuperação de senha (TASK-020/021) dependem de um envio que não permita injeção de cabeçalhos nem vaze dados pelo log.
- **Onde:** `domain/mail.ts`, `lib/smtp-mailer.ts`, `config/env.ts`, `cli/send-test-mail.ts`; testes `smtp-mailer.test.ts` (unit e integração com Mailpit via Testcontainers), `env.test.ts`.

## Pendências de segurança
Registradas pelo papel da Segurança; não são decisões.
- Tomada antecipada de conta (risco residual, TASK-020): quem cadastra o e-mail de outra pessoa cria uma senha ainda não verificada. Ela é descartada se o dono entrar com Google, mas, se o dono clicar no link de verificação que o atacante disparou, a senha do atacante passa a valer. O e-mail avisa "Se não foi você, não clique". Fecha com a redefinição de senha da TASK-021.
- Rate limit de cadastro e login por IP: atrás do `web` todos compartilham o bucket de `trustProxy` (ver item abaixo), então 5 cadastros por 10 min valem para o campus inteiro até a TASK-012.
- `trustProxy` × rate limit: atrás do `web`, todos os usuários compartilham um bucket; o `compose.yaml` não vai para produção antes da TASK-012 (médio).
- Role do Postgres de runtime separada da de migração (hoje é o superusuário `postgres`; Humano). Ao separar, a role de runtime terá só `INSERT`/`UPDATE` em `AdminBootstrap`, sem `DELETE`: apagar o marcador reabre o `admin:bootstrap`.
- `npm audit --omit=dev` (após a remoção do Next): cross-spawn (crítico) e effect (alto, via CLI do prisma); minimatch saiu (Humano).
- Limite de 10/min por IP × NAT do campus (recalibrar na TASK-012).
- Reservas sem rate limit nem limite de duração/antecedência: um usuário logado bloqueia salas com PENDING (a constraint conta PENDING). Com os vários dias, um pedido novo tem no máximo 31 dias, cada um dentro do próprio dia local, então já não bloqueia uma sala por anos como um único período até 9999; isso reduz o abuso, mas não fecha o item (reservas antigas longas continuam como 1 slot). Decisão do Humano: limite por `userId` em POST /api/bookings e teto de PENDING ativas/duração (alto; TASK-006).
- Mailpit é um coletor sem autenticação: não entra em ambiente com usuários reais. Quando a TASK-020/021 mandar links de verificação e redefinição, quem acessa o host lê esses tokens; antes disso é preciso `SMTP_*` reais (pergunta 16).
- Mailpit não tem autenticação e guarda os e-mails (inclusive futuros links de verificação e redefinição, TASK-020/021): fica só em `127.0.0.1`, SMTP interno no `compose.yaml`, sem volume; não entra em ambiente com usuários reais, que exige `SMTP_*` reais (pergunta 16; Humano).
