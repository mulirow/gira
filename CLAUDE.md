# Gira — gestão de salas do CAC/UFPE

Produto: agenda por sala + montagem das salas disponíveis por semestre para as coordenações. Dor real: trabalho manual em papel/planilha, não conflito de horário. Salas podem estar inoperantes (ar-condicionado, material). Cada coordenação é dona de suas salas e só seus gestores aprovam. Professores e alunos solicitam.

## Regras invioláveis
- NUNCA rode git commit, push, checkout, switch, branch, reset, stash, merge, rebase ou gh pr. Git só leitura (status, diff, log). Commits são do Humano.
- Trabalhe só na task ativa da nota SPEC e só nos arquivos listados nela. Precisa de outro arquivo? Registre na nota STATUS e pare.
- Ao terminar sua parte: atualize sua seção na nota STATUS (feito, arquivos alterados, comandos de teste, pendências) em no máximo 10 linhas e responda pela conexão só "FEITO" ou "BLOQUEADO: <motivo em 1 linha>".
- Converse apenas com agentes conectados a você. Respostas pela conexão: no máximo 3 linhas; detalhes vão na nota STATUS.

## Stack
- backend/: Node 24, TypeScript, Fastify 5, Prisma 7, PostgreSQL, zod, better-auth (Google, só @ufpe.br e @cin.ufpe.br, domínio exato), pino, OpenAPI.
- frontend/: React, Vite, TypeScript, React Router, TanStack Query, react-hook-form + zod, Tailwind, shadcn/ui, cliente tipado gerado do OpenAPI.
- e2e/: Playwright. infra/observability/: Loki, Grafana Alloy, Prometheus, Grafana.

## Arquitetura
- backend: routes → controllers → services → repositories. Estrutura e nomes no papel do Backend; decisões em docs/architecture.md.
  - Prisma só em repositories. Services e policies não importam Fastify, Prisma, zod nem schemas/; dependências injetadas por parâmetro.
  - Contrato HTTP em schemas/ (zod); tipos usados por mais de uma camada em domain/ (entidades e interfaces <Domínio>Store); services e controllers não importam de repositories/.
  - Autorização em policies/, chamada pelo service. Rotas autenticadas usam onRequest: app.requireAuth.
- frontend: mobile-first; features/<domínio>, components/ genéricos, pages/ só compõe.
- O app Next antigo (src/) é referência de comportamento, não de estrutura.
- Detalhes: docs/architecture.md (leia só se a spec pedir).

## Código
Simples e legível. Funções curtas, sem abstração prematura, sem `any`. Código em inglês, UI em português. Logs só pelo logger do projeto, sem dados pessoais ou tokens.

## Testes e economia de tokens
- Durante o trabalho, rode só os testes afetados (`npx vitest run <caminho> --reporter=dot`). Suíte completa só no QA.
- Não cole saídas longas; resuma falhas em 1–3 linhas.
- Leia os arquivos que a spec indica; não varra o repositório.