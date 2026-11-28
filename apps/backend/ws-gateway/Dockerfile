FROM node:24-slim AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/*/package.json ./packages/
COPY apps/backend/ws-gateway/package.json apps/backend/ws-gateway/
RUN pnpm fetch
COPY . .
RUN pnpm install --offline --frozen-lockfile && pnpm -r --filter "./packages/**" build && pnpm --filter @faltu/ws-gateway build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder --chown=node:node /app .
USER node
EXPOSE 3001
CMD ["node", "apps/backend/ws-gateway/node_modules/tsx/dist/cli.mjs", "apps/backend/ws-gateway/dist/server.js"]
