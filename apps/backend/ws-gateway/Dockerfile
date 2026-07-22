FROM node:24-slim AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10 --activate

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/backend/ws-gateway/package.json apps/backend/ws-gateway/
RUN pnpm fetch

COPY . .
RUN pnpm install --offline && pnpm --filter @faltu/ws-gateway build

FROM node:24-slim
WORKDIR /app
COPY --from=builder /app/apps/backend/ws-gateway/dist ./dist
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/node_modules ./node_modules
EXPOSE 3001
CMD ["node", "dist/server.js"]
