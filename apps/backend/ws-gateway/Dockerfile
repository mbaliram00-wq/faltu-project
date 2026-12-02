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
# Production-only closure, pruned inside the deploy output so the runtime COPY
# layer never contains the build-only bytes.
RUN pnpm --filter @faltu/ws-gateway deploy --prod --legacy /out \
 && printf '{"name":"@faltu/modules","exports":{"./*":"./*/dist/index.js"}}' > /out/node_modules/@faltu/modules/package.json \
 && rm -rf /out/node_modules/typescript /out/node_modules/.pnpm/typescript@* /out/node_modules/.pnpm/node_modules/typescript /out/node_modules/.pnpm/*/node_modules/typescript \
 && rm -rf /out/node_modules/.pnpm/@typescript+typescript* /out/node_modules/.pnpm/node_modules/@typescript \
 && rm -rf /out/node_modules/.pnpm/prisma@* /out/node_modules/.pnpm/@prisma+engines@* /out/node_modules/.pnpm/@prisma+studio-core@* /out/node_modules/.pnpm/@prisma+config@* /out/node_modules/.pnpm/@prisma+dev@* /out/node_modules/.pnpm/@electric-sql+pglite@* /out/node_modules/.pnpm/effect@* \
 && rm -rf /out/node_modules/.pnpm/node_modules/prisma /out/node_modules/.pnpm/node_modules/@prisma/engines /out/node_modules/.pnpm/node_modules/@prisma/studio-core /out/node_modules/.pnpm/node_modules/@prisma/config /out/node_modules/.pnpm/node_modules/@electric-sql /out/node_modules/.pnpm/node_modules/effect \
 && rm -rf /out/node_modules/.pnpm/*/node_modules/prisma /out/node_modules/.pnpm/*/node_modules/effect \
 && rm -rf /out/src /out/Dockerfile /out/tsconfig.tsbuildinfo

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder --chown=node:node /out/ ./
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/*
USER node
EXPOSE 3001
CMD ["node", "dist/server.js"]
