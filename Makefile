SHELL := /bin/bash
.PHONY: setup dev gate verify polish db-reset clean help lint test typecheck build check-api-contract check-docs check-workspace check-monorepo health buyer-web admin-web partner-web support-web picker-web rider-web kitchen-web manager-web restaurant-web supplier-web demo-e2e ws-smoke typesense-up typesense-reindex buyer-mobile delivery-mobile picker-mobile kitchen-mobile partner-mobile manager-mobile restaurant-mobile support-mobile supplier-mobile admin-mobile

help:
	@echo "Faltu Development Commands"
	@echo "  make setup     — Full first-time setup (install, infra, seed, build packages)"
	@echo "  make dev       — Build packages + start monolith + WS gateway"
	@echo "  make buyer-web — Vite buyer UI on :5173 (API on :3000)"
	@echo "  make admin-web — Vite admin ops UI on :5174"
	@echo "  make partner-web — Faltu Grocery Store Partner (Vite) on :5175"
	@echo "  make support-web — Vite support CS UI on :5176"
	@echo "  make picker-web — Vite picker UI on :5177"
	@echo "  make rider-web — Vite rider UI on :5178"
	@echo "  make kitchen-web — Vite kitchen prep UI on :5179"
	@echo "  make manager-web — Vite manager UI on :5180"
	@echo "  make restaurant-web — Faltu Restaurant partner console (Vite) on :5182"
	@echo "  make supplier-web — Vite supplier restock UI on :5181"
	@echo "  make demo-e2e  — API happy-path smoke (needs make dev)"
	@echo "  make ws-smoke  — WebSocket subscribe + Redis fanout smoke (needs make dev)"
	@echo "  make typesense-up — Start Typesense (docker compose --profile search)"
	@echo "  make typesense-reindex — Index products into Typesense"
	@echo "  make buyer-mobile — Expo buyer app (pnpm --filter @faltu/buyer-mobile start)"
	@echo "  make delivery-mobile — Expo rider shell (pnpm --filter @faltu/delivery-mobile start)"
	@echo "  make picker-mobile — Expo picker shell (pnpm --filter @faltu/picker-mobile start)"
	@echo "  make kitchen-mobile — Expo kitchen shell (pnpm --filter @faltu/kitchen-mobile start)"
	@echo "  make partner-mobile — Faltu Grocery Store Partner (pnpm --filter @faltu/partner-mobile start)"
	@echo "  make restaurant-mobile — Faltu Restaurant partner console (pnpm --filter @faltu/restaurant-mobile start)"
	@echo "  make manager-mobile — Expo manager shell (pnpm --filter @faltu/manager-mobile start)"
	@echo "  make support-mobile — Expo support CS shell (pnpm --filter @faltu/support-mobile start)"
	@echo "  make supplier-mobile — Expo supplier restock shell (pnpm --filter @faltu/supplier-mobile start)"
	@echo "  make admin-mobile — Expo admin ops shell (pnpm --filter @faltu/admin-mobile start)"
	@echo "  make health    — Curl monolith + ws-gateway /health"
	@echo "  make check-docs — Docs Status labels, links, fences, API contract"
	@echo "  make check-api-contract — OpenAPI ↔ routes ↔ matrix"
	@echo "  make check-workspace — Package naming, exports, no cross-module deps"
	@echo "  make check-monorepo — workspace + api + env + docs"
	@echo "  make lint|test|typecheck|build"
	@echo "  make db-reset  — Wipe volumes, recreate DB, re-seed"
	@echo "  make clean     — Remove node_modules, dist files, docker volumes"

setup:
	@echo "==> Checking prerequisites..."
	@node --version | grep -q "v24" || (echo "Node.js 24 required"; exit 1)
	@pnpm --version 2>/dev/null | grep -q "10.33" || (echo "Installing pnpm..."; corepack enable && corepack prepare pnpm@10.33.0 --activate)
	@docker info >/dev/null 2>&1 || (echo "Docker required"; exit 1)
	@echo "==> Configuring environment..."
	@cp -n .env.example .env 2>/dev/null; true
	@if grep -q "your-jwt-secret" .env 2>/dev/null; then \
		sed -i "s|<your-jwt-secret>|$$(openssl rand -hex 32)|" .env; \
	fi
	@echo "==> Installing dependencies..."
	@pnpm install
	@echo "==> Building workspace packages (exports resolve to dist/)..."
	@pnpm run build:packages
	@echo "==> Starting infrastructure..."
	@docker compose up -d
	@echo "==> Waiting for PostgreSQL..."
	@until docker compose exec postgres pg_isready -U faltu -d faltudb 2>/dev/null; do sleep 2; done
	@echo "==> Pushing schema..."
	@pnpm --filter @faltu/db db:push
	@echo "==> Seeding data..."
	@pnpm --filter @faltu/db db:seed
	@echo "==> Done. Run 'make dev' to start the monolith."

dev:
	pnpm eco dev

buyer-web:
	pnpm --filter @faltu/buyer-web dev

admin-web:
	pnpm --filter @faltu/admin-web dev

partner-web:
	pnpm --filter @faltu/partner-web dev

support-web:
	pnpm --filter @faltu/support-web dev

picker-web:
	pnpm --filter @faltu/picker-web dev

rider-web:
	pnpm --filter @faltu/rider-web dev

kitchen-web:
	pnpm --filter @faltu/kitchen-web dev

manager-web:
	pnpm --filter @faltu/manager-web dev

restaurant-web:
	pnpm --filter @faltu/restaurant-web dev

supplier-web:
	pnpm --filter @faltu/supplier-web dev

demo-e2e:
	pnpm demo:e2e

ws-smoke:
	pnpm ws:smoke

typesense-up:
	docker compose --profile search up -d typesense

typesense-reindex:
	pnpm --filter @faltu/modules/catalog build
	pnpm typesense:reindex

buyer-mobile:
	pnpm --filter @faltu/buyer-mobile start

delivery-mobile:
	pnpm --filter @faltu/delivery-mobile start

picker-mobile:
	pnpm --filter @faltu/picker-mobile start

kitchen-mobile:
	pnpm --filter @faltu/kitchen-mobile start

partner-mobile:
	pnpm --filter @faltu/partner-mobile start

restaurant-mobile:
	pnpm --filter @faltu/restaurant-mobile start

manager-mobile:
	pnpm --filter @faltu/manager-mobile start

support-mobile:
	pnpm --filter @faltu/support-mobile start

supplier-mobile:
	pnpm --filter @faltu/supplier-mobile start

admin-mobile:
	pnpm --filter @faltu/admin-mobile start

health:
	pnpm eco health

check-api-contract:
	pnpm check:api-contract

check-docs:
	pnpm check:docs

check-workspace:
	pnpm check:workspace

check-monorepo:
	pnpm check:monorepo

lint:
	pnpm lint

test:
	pnpm test

typecheck:
	pnpm typecheck

build:
	pnpm build

db-reset:
	docker compose down -v && docker compose up -d && \
		sleep 3 && \
		pnpm --filter @faltu/db db:push && \
		pnpm --filter @faltu/db db:seed

clean:
	rm -rf node_modules
	rm -rf apps/backend/*/node_modules apps/*-app/node_modules apps/ad-platform/node_modules
	rm -rf packages/*/node_modules packages/modules/*/node_modules
	rm -rf apps/backend/*/dist apps/*-app/dist apps/ad-platform/dist
	rm -rf packages/*/dist packages/modules/*/dist
	docker compose down -v
	@echo "==> Clean. Run 'make setup' to rebuild."
