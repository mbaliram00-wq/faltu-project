FROM node:26-slim AS builder
WORKDIR /app
# Node ≥25 no longer bundles corepack; install it explicitly.
RUN npm install -g corepack@latest && corepack enable && corepack prepare pnpm@10 --activate

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/*/package.json ./packages/
COPY apps/backend/ws-gateway/package.json apps/backend/ws-gateway/
RUN pnpm fetch

COPY . .
RUN pnpm install --offline && pnpm -r --filter "./packages/**" build && pnpm --filter @faltu/ws-gateway build

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder --chown=node:node /app .
USER node
EXPOSE 3001
CMD ["node", "apps/backend/ws-gateway/node_modules/tsx/dist/cli.mjs", "apps/backend/ws-gateway/dist/server.js"]
