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
# Production-only closure. Prune inside the deploy output so the runtime COPY
# layer never contains the bytes. Removed: TypeScript (package and native
# compiler), the Prisma CLI/migrate/studio stack and its deps. dist imports
# none of them; Prisma's generated client and @prisma/client stay.
RUN pnpm --filter @faltu/monolith deploy --prod --legacy /out \
 && printf '{"name":"@faltu/modules","exports":{"./*":"./*/dist/index.js"}}' > /out/node_modules/@faltu/modules/package.json \
 && rm -rf /out/node_modules/typescript /out/node_modules/.pnpm/typescript@* /out/node_modules/.pnpm/node_modules/typescript /out/node_modules/.pnpm/*/node_modules/typescript \
 && rm -rf /out/node_modules/.pnpm/@typescript+typescript* /out/node_modules/.pnpm/node_modules/@typescript \
 && rm -rf /out/node_modules/.pnpm/prisma@* /out/node_modules/.pnpm/@prisma+engines@* /out/node_modules/.pnpm/@prisma+studio-core@* /out/node_modules/.pnpm/@prisma+config@* /out/node_modules/.pnpm/@prisma+dev@* /out/node_modules/.pnpm/@electric-sql+pglite@* /out/node_modules/.pnpm/effect@* \
 && rm -rf /out/node_modules/.pnpm/node_modules/prisma /out/node_modules/.pnpm/node_modules/@prisma/engines /out/node_modules/.pnpm/node_modules/@prisma/studio-core /out/node_modules/.pnpm/node_modules/@prisma/config /out/node_modules/.pnpm/node_modules/@electric-sql /out/node_modules/.pnpm/node_modules/effect \
 && rm -rf /out/node_modules/.pnpm/*/node_modules/prisma /out/node_modules/.pnpm/*/node_modules/effect \
 && rm -rf /out/src /out/Dockerfile /out/docker-setup.sh /out/tsconfig.tsbuildinfo

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder --chown=node:node /out/ ./
# OpenAPI documents are read at request time from ./docs (server.ts).
COPY --from=builder --chown=node:node /app/docs/openapi.json /app/docs/openapi.yml ./docs/
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
 && mkdir -p /app/uploads && chown node:node /app/uploads
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/*
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]
