FROM node:24-slim AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/backend/monolith/package.json apps/backend/monolith/
RUN pnpm fetch
COPY . .
RUN pnpm install --offline --frozen-lockfile && pnpm -r --filter "./packages/**" --filter "./apps/buyer-app" build && pnpm --filter @faltu/monolith build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder --chown=node:node /app .
RUN mkdir -p /app/uploads && chown node:node /app/uploads
USER node
EXPOSE 3000
CMD ["node", "apps/backend/monolith/node_modules/tsx/dist/cli.mjs", "apps/backend/monolith/dist/server.js"]
