FROM node:24-slim AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10 --activate

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/*/package.json ./packages/
COPY apps/backend/ws-gateway/package.json apps/backend/ws-gateway/
RUN pnpm fetch

COPY . .
RUN pnpm install --offline \
    && pnpm --filter @faltu/utils build \
    && pnpm --filter @faltu/modules/event-bus build \
    && pnpm --filter @faltu/ws-gateway build

FROM node:24-slim
WORKDIR /app
COPY --from=builder /app .
EXPOSE 3001
CMD ["node", "apps/backend/ws-gateway/node_modules/tsx/dist/cli.mjs", "apps/backend/ws-gateway/dist/server.js"]
