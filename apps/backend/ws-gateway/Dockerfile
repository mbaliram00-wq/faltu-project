FROM node:26-slim AS builder
WORKDIR /app
RUN npm install -g corepack@latest && corepack enable && corepack prepare pnpm@10.33.0 --activate

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/*/package.json ./packages/
COPY apps/backend/ws-gateway/package.json apps/backend/ws-gateway/
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    PNPM_STORE_DIR=/pnpm/store pnpm install --frozen-lockfile
RUN pnpm -r --filter "./packages/**" build
RUN pnpm --filter @faltu/ws-gateway build

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder --chown=node:node /app .
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/*
USER node
EXPOSE 3001
CMD ["node", "apps/backend/ws-gateway/node_modules/tsx/dist/cli.mjs", "apps/backend/ws-gateway/dist/server.js"]
