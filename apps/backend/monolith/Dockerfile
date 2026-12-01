FROM node:26-slim AS builder
WORKDIR /app
RUN npm install -g corepack@latest && corepack enable && corepack prepare pnpm@10.33.0 --activate
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/backend/monolith/package.json apps/backend/monolith/
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    PNPM_STORE_DIR=/pnpm/store pnpm install --frozen-lockfile
RUN pnpm -r --filter "./packages/**" --filter "./apps/buyer-app" build
RUN pnpm --filter @faltu/monolith build

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder --chown=node:node /app .
RUN mkdir -p /app/uploads && chown node:node /app/uploads
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/*
USER node
EXPOSE 3000
CMD ["node", "apps/backend/monolith/node_modules/tsx/dist/cli.mjs", "apps/backend/monolith/dist/server.js"]
