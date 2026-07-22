SHELL := /bin/bash
.PHONY: setup dev gate db-reset clean help lint test typecheck build

help:
	@echo "WerOne Development Commands"
	@echo "  make setup     — Full first-time setup (install tools, start infra, seed DB)"
	@echo "  make dev       — Start the monolith (all 8 modules) with hot-reload"
	@echo "  make gate      — Run pre-push gate: typecheck + test + lint + build"
	@echo "  make lint      — Run ESLint"
	@echo "  make test      — Run Vitest"
	@echo "  make typecheck — Run TypeScript type checking"
	@echo "  make build     — Build all packages"
	@echo "  make db-reset  — Wipe volumes, recreate DB, re-seed"
	@echo "  make clean     — Remove node_modules, dist files, docker volumes"

setup:
	@echo "==> Checking prerequisites..."
	@node --version | grep -q "v24" || (echo "Node.js 24 required"; exit 1)
	@pnpm --version 2>/dev/null | grep -q "10.33" || (echo "Installing pnpm..."; corepack enable && corepack prepare)
	@docker info >/dev/null 2>&1 || (echo "Docker required"; exit 1)
	@echo "==> Configuring environment..."
	@cp -n .env.example .env 2>/dev/null; true
	@if grep -q "your-jwt-secret" .env 2>/dev/null; then \
		sed -i "s|<your-jwt-secret>|$$(openssl rand -hex 32)|" .env; \
	fi
	@echo "==> Installing dependencies..."
	@pnpm install
	@echo "==> Building shared packages..."
	@pnpm --filter @faltu/types build 2>/dev/null; true
	@echo "==> Starting infrastructure..."
	@docker compose up -d
	@echo "==> Waiting for PostgreSQL..."
	@until docker compose exec postgres pg_isready -U werone -d weronedb 2>/dev/null; do sleep 2; done
	@echo "==> Pushing schema..."
	@pnpm --filter @faltu/db prisma db push 2>/dev/null; true
	@echo "==> Seeding data..."
	@pnpm --filter @faltu/db prisma db seed 2>/dev/null; true
	@echo "==> Done. Run 'make dev' to start the monolith."

dev:
	pnpm eco dev

gate:
	pnpm eco gate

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
		pnpm --filter @faltu/db prisma db push && \
		pnpm --filter @faltu/db prisma db seed

clean:
	rm -rf node_modules apps/*/node_modules packages/*/node_modules
	rm -rf apps/*/dist packages/*/dist
	docker compose down -v
	@echo "==> Clean. Run 'make setup' to rebuild."
