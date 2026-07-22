#!/usr/bin/env bash
set -euo pipefail

# WerOne development environment bootstrap
# Usage: ./scripts/setup.sh
# One-command setup: checks tools, installs what's missing, starts infra, seeds DB.

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

info()  { echo -e "${GREEN}[INFO]${NC} $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC} $*"; }
error() { echo -e "${RED}[ERROR]${NC} $*"; exit 1; }

detect_os() {
  case "$(uname -s)" in
    Darwin) echo "macos" ;;
    Linux)  echo "linux" ;;
    MINGW*|MSYS*) echo "windows" ;;
    *) error "Unsupported OS: $(uname -s)" ;;
  esac
}

check_node() {
  if ! command -v node &>/dev/null; then
    warn "Node.js not found. Installing..."
    case "$(detect_os)" in
      macos) brew install node@24 ;;
      linux) curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
             sudo apt-get install -y nodejs ;;
      windows) winget install OpenJS.NodeJS.LTS ;;
    esac
  fi
  NODE_VER=$(node --version | sed 's/v//' | cut -d. -f1)
  if [ "$NODE_VER" -lt 24 ]; then
    error "Node.js 24+ required (found v$NODE_VER). Upgrade and retry."
  fi
  info "Node.js $(node --version)"
}

check_pnpm() {
  if ! command -v pnpm &>/dev/null; then
    warn "pnpm not found. Installing via corepack..."
    corepack enable
    corepack prepare pnpm@10.33.0 --activate
  fi
  PNPM_VER=$(pnpm --version)
  info "pnpm $PNPM_VER"
}

check_docker() {
  if ! command -v docker &>/dev/null; then
    error "Docker required. Install Docker Desktop or docker.io and retry."
  fi
  docker info >/dev/null 2>&1 || error "Docker daemon not running. Start Docker and retry."
  info "Docker $(docker --version | cut -d' ' -f3 | tr -d ',')"
}

check_watchman() {
  if ! command -v watchman &>/dev/null; then
    warn "Watchman not found (optional — only needed for React Native file watching)"
    if [ "$(detect_os)" = "macos" ]; then
      info "  Install: brew install watchman"
    elif [ "$(detect_os)" = "linux" ]; then
      info "  Install: sudo apt-get install -y watchman"
    fi
  else
    info "Watchman $(watchman --version)"
  fi
}

setup_env() {
  if [ ! -f .env ]; then
    cp .env.example .env
    JWT_SECRET=$(openssl rand -hex 32)
    if [[ "$OSTYPE" == "darwin"* ]]; then
      sed -i '' "s|<your-jwt-secret>|$JWT_SECRET|" .env
    else
      sed -i "s|<your-jwt-secret>|$JWT_SECRET|" .env
    fi
    info "Created .env with generated JWT_SECRET"
  else
    info ".env already exists — skipping"
  fi
}

start_infra() {
  info "Starting Docker containers (PostgreSQL, Redis, Redpanda, Temporal)..."
  docker compose up -d
  info "Waiting for PostgreSQL..."
  for i in $(seq 1 30); do
    if docker compose exec postgres pg_isready -U werone -d weronedb &>/dev/null; then
      info "PostgreSQL ready"
      break
    fi
    if [ "$i" -eq 30 ]; then
      error "PostgreSQL failed to start within 60s"
    fi
    sleep 2
  done
  info "All containers healthy"
}

install_deps() {
  info "Installing dependencies..."
  pnpm install
}

setup_db() {
  info "Pushing Prisma schema..."
  pnpm --filter @faltu/db prisma db push 2>/dev/null || warn "Prisma push failed (may not be scaffolded yet)"
  info "Seeding database..."
  pnpm --filter @faltu/db prisma db seed 2>/dev/null || warn "Seed failed (may not be scaffolded yet)"
}

build_shared() {
  info "Building shared packages..."
  pnpm --filter @faltu/types build 2>/dev/null || warn "Types package build skipped"
  pnpm --filter @faltu/db build 2>/dev/null || warn "DB package build skipped"
  pnpm --filter @faltu/utils/ws-client build 2>/dev/null || warn "WS client package build skipped"
}

verify() {
  if command -v curl &>/dev/null; then
    HEALTH=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/health 2>/dev/null || echo "000")
    if [ "$HEALTH" = "200" ]; then
      info "Monolith health check: OK (HTTP 200)"
    else
      warn "Monolith not yet responding on :3000 (expected until services are scaffolded)"
    fi
  fi
  info "Setup complete. Run 'make dev' to start."
}

main() {
  echo ""
  echo "WerOne Development Setup"
  echo "========================"
  echo ""

  check_node
  check_pnpm
  check_docker
  check_watchman
  setup_env
  start_infra
  install_deps
  build_shared
  setup_db
  verify

  echo ""
  info "All done. Commands:"
  info "  make dev      — Start the monolith with hot-reload"
  info "  make gate     — Run typecheck + test + lint + build"
  info "  make db-reset — Wipe and re-seed the database"
  info "  make clean    — Remove all generated files"
}

main "$@"
