FROM node:24-slim AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10 --activate

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/backend/monolith/package.json apps/backend/monolith/
RUN pnpm fetch

COPY . .
RUN pnpm install --offline && pnpm --filter @faltu/monolith... build

FROM node:24-slim
WORKDIR /app
COPY --from=builder /app/apps/backend/monolith/dist ./dist
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/docs/openapi.yml ./docs/openapi.yml
COPY --from=builder /app/docs/openapi.json ./docs/openapi.json
EXPOSE 3000
CMD ["node", "dist/server.js"]
