FROM node:26-slim AS builder
WORKDIR /app
RUN npm install -g corepack@latest && corepack enable && corepack prepare pnpm@10 --activate
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/*/package.json ./packages/
COPY apps/backend/ws-gateway/package.json apps/backend/ws-gateway/
RUN pnpm fetch
COPY . .
RUN pnpm install --ignore-scripts
RUN pnpm --filter @faltu/db exec prisma generate
RUN pnpm -r --filter "./packages/**" build
RUN pnpm --filter @faltu/ws-gateway build
RUN set -eux; \
    rm -rf /deploy; mkdir -p /deploy; \
    cp -a node_modules /deploy/; \
    mkdir -p /deploy/packages /deploy/apps/backend/ws-gateway; \
    for d in packages/*; do \
      [ -d "$$d" ] || continue; \
      mkdir -p "/deploy/$$d"; \
      [ -f "$$d/package.json" ] && cp "$$d/package.json" "/deploy/$$d/"; \
      [ -d "$$d/dist" ] && cp -a "$$d/dist" "/deploy/$$d/"; \
      [ -d "$$d/prisma" ] && cp -a "$$d/prisma" "/deploy/$$d/"; \
    done; \
    cp apps/backend/ws-gateway/package.json /deploy/apps/backend/ws-gateway/; \
    cp -a apps/backend/ws-gateway/dist /deploy/apps/backend/ws-gateway/; \
    [ -d apps/backend/ws-gateway/node_modules ] && cp -a apps/backend/ws-gateway/node_modules /deploy/apps/backend/ws-gateway/ || true

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder --chown=node:node /app .
USER node
EXPOSE 3001
CMD ["node", "apps/backend/ws-gateway/node_modules/tsx/dist/cli.mjs", "apps/backend/ws-gateway/dist/server.js"]
