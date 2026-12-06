FROM node:24-bookworm-slim AS base
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/* \
    && chown node:node /app

FROM base AS migrate
USER node
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node backend/package.json ./backend/
RUN npm ci
COPY --chown=node:node prisma.config.ts ./
COPY --chown=node:node prisma ./prisma
CMD ["npm", "run", "db:migrate"]

FROM migrate AS build
ENV NEXT_TELEMETRY_DISABLED=1
COPY --chown=node:node next.config.ts postcss.config.mjs tsconfig.json ./
COPY --chown=node:node public ./public
COPY --chown=node:node src ./src
RUN npm run db:generate
# Next.js loads server modules during compilation with temporary configuration.
RUN NEXT_BUILD_STANDALONE=1 \
    DATABASE_URL=postgresql://127.0.0.1:5432/gira \
    BETTER_AUTH_URL=http://localhost:3000 \
    BETTER_AUTH_SECRET="$(openssl rand -hex 32)" \
    npm run build

FROM migrate AS backend-build
COPY --chown=node:node tsconfig.base.json ./
COPY --chown=node:node backend ./backend
# prisma.config.ts reads DATABASE_URL; generate only needs a placeholder.
RUN DATABASE_URL=postgresql://127.0.0.1:5432/gira npm run db:generate -w backend
RUN npm run build -w backend

FROM base AS backend
ENV NODE_ENV=production
COPY --from=backend-build /app/node_modules ./node_modules
COPY --from=backend-build /app/backend/package.json ./backend/package.json
COPY --from=backend-build /app/backend/dist ./backend/dist
USER node
EXPOSE 3333
CMD ["node", "backend/dist/server.js"]

FROM base AS app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
