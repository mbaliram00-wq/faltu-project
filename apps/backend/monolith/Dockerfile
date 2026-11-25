FROM node:26-slim AS builder
WORKDIR /app
RUN npm install -g corepack@latest && corepack enable && corepack prepare pnpm@10 --activate
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/backend/monolith/package.json apps/backend/monolith/
COPY packages/*/package.json ./packages/
COPY apps/buyer-app/package.json apps/buyer-app/
RUN pnpm fetch
COPY . .
RUN pnpm install --ignore-scripts
RUN pnpm --filter @faltu/db exec prisma generate
RUN pnpm -r --filter "./packages/**" --filter "./apps/buyer-app" build
RUN pnpm --filter @faltu/monolith build

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder --chown=node:node /app .
RUN mkdir -p /app/uploads && chown node:node /app/uploads
USER node
EXPOSE 3000
CMD ["node", "apps/backend/monolith/node_modules/tsx/dist/cli.mjs", "apps/backend/monolith/dist/server.js"]
