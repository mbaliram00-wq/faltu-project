FROM node:26-slim AS builder
WORKDIR /app
# Node ≥25 no longer bundles corepack; install it explicitly.
RUN npm install -g corepack@latest && corepack enable && corepack prepare pnpm@10 --activate
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/backend/monolith/package.json apps/backend/monolith/
RUN pnpm fetch
COPY . .
RUN pnpm install --offline && pnpm -r --filter "./packages/**" --filter "./apps/buyer-app" build && pnpm --filter @faltu/monolith build

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder --chown=node:node /app .
# The named upload volume is initialized with ownership for the non-root app user.
RUN mkdir -p /app/uploads && chown node:node /app/uploads
USER node
EXPOSE 3000
CMD ["node", "apps/backend/monolith/node_modules/tsx/dist/cli.mjs", "apps/backend/monolith/dist/server.js"]
