FROM node:24.11.0-bookworm-slim AS base
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/* \
    && chown node:node /app

FROM base AS deps
USER node
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node backend/package.json ./backend/
COPY --chown=node:node frontend/package.json ./frontend/
COPY --chown=node:node e2e/package.json ./e2e/
RUN npm ci

FROM deps AS migrate
COPY --chown=node:node backend/prisma.config.ts ./backend/
COPY --chown=node:node backend/prisma ./backend/prisma
CMD ["npm", "run", "db:migrate", "-w", "backend"]

FROM deps AS backend-build
COPY --chown=node:node tsconfig.base.json ./
COPY --chown=node:node backend ./backend
# prisma.config.ts reads DATABASE_URL; generate only needs a placeholder.
RUN DATABASE_URL=postgresql://127.0.0.1:5432/gira npm run db:generate -w backend \
    && npm run build -w backend

FROM base AS backend
ENV NODE_ENV=production
USER node
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node backend/package.json ./backend/
COPY --chown=node:node frontend/package.json ./frontend/
COPY --chown=node:node e2e/package.json ./e2e/
RUN npm ci --omit=dev -w backend
COPY --from=backend-build --chown=node:node /app/backend/dist ./backend/dist
EXPOSE 3333
CMD ["node", "backend/dist/server.js"]

FROM deps AS frontend-build
COPY --chown=node:node tsconfig.base.json ./
COPY --chown=node:node frontend ./frontend
RUN npm run build -w frontend

FROM nginxinc/nginx-unprivileged:1.28.0-alpine AS web
COPY infra/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY infra/web/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=frontend-build /app/frontend/dist /usr/share/nginx/html
EXPOSE 8080
