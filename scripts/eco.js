#!/usr/bin/env node
import { execSync, spawn } from 'node:child_process'
import { argv, exit } from 'node:process'

const [, , cmd, ...args] = argv

const commands = {
  'check:api-contract'() {
    execSync('pnpm check:api-contract', { stdio: 'inherit', shell: true })
  },

  'check:docs'() {
    execSync('pnpm check:docs', { stdio: 'inherit', shell: true })
  },

  'openapi:json'() {
    execSync('pnpm openapi:json', { stdio: 'inherit', shell: true })
  },

  dev() {
    // Package exports resolve to dist/ — build libraries before hot-reload servers.
    execSync('pnpm run build:packages', { stdio: 'inherit', shell: true })
    execSync(
      'pnpm --filter @faltu/monolith dev & pnpm --filter @faltu/ws-gateway dev & wait',
      { stdio: 'inherit', shell: true },
    )
  },

  status() {
    execSync('node docs/scripts/check-workspace.mjs', { stdio: 'inherit', shell: true })
    console.log('')
    execSync('pnpm ls -r --depth -1 2>/dev/null || pnpm ls -r', { stdio: 'inherit', shell: true })
  },

  workspace() {
    execSync('pnpm check:workspace', { stdio: 'inherit', shell: true })
  },

  monorepo() {
    execSync('pnpm check:monorepo', { stdio: 'inherit', shell: true })
  },

  e2e() {
    execSync('pnpm test:integration', { stdio: 'inherit', shell: true })
  },

  health() {
    const urls = ['http://localhost:3000/health', 'http://localhost:3001/health']
    let failed = false
    for (const url of urls) {
      try {
        execSync(`curl -sf ${url} && echo " OK: ${url}"`, { stdio: 'inherit', shell: true })
      } catch {
        failed = true
        console.error(`FAIL: ${url}`)
      }
    }
    // A green process exit after a failed health probe hides broken services.
    if (failed) exit(1)
  },

  logs() {
    const svc = args[0]
    if (!svc) { console.log('Usage: pnpm eco logs <filter>\n  e.g. pnpm eco logs monolith'); exit(1) }
    execSync(`pnpm --filter @faltu/${svc} logs ${args.slice(1).join(' ')} 2>/dev/null || journalctl --user -u faltu-${svc} --lines 50 -f`, { stdio: 'inherit', shell: true })
  },

  'db:push'() {
    execSync('pnpm --filter @faltu/db db:push', { stdio: 'inherit' })
  },

  'db:seed'() {
    execSync('pnpm --filter @faltu/db db:seed', { stdio: 'inherit' })
  },

  'db:studio'() {
    spawn('pnpm', ['--filter', '@faltu/db', 'db:studio'], { stdio: 'inherit', shell: true })
  },

  'db:migrate'() {
    execSync('pnpm --filter @faltu/db db:migrate', { stdio: 'inherit' })
  },

  'db:status'() {
    try {
      execSync('pnpm --filter @faltu/db exec prisma db execute --stdin <<< "SELECT 1"', { stdio: 'inherit', shell: true })
      console.log('DB: connected')
    } catch {
      console.error('DB: connection failed')
      exit(1)
    }
  },

  help() {
    console.log(`
Usage: pnpm eco <command> [args]

Commands:
  dev               Build packages + monolith (:3000) + WS gateway (:3001)
  status            Workspace integrity + package list
  workspace         Workspace package conventions only
  monorepo          workspace + api-contract + env-docs + docs
  health            Curl /health on monolith + ws-gateway
  logs <svc>        Tail logs (e.g. monolith, ws-gateway)
  e2e               Integration tests
  check:api-contract  OpenAPI ↔ routes ↔ matrix
  check:docs        Docs hygiene
  openapi:json      Regenerate docs/openapi.json from YAML
  db:push|seed|studio|migrate|status
  <script>          Passthrough: pnpm eco lint | test | build …
  help

See docs/MONOREPO.md and docs/STAGE1_READING_LIST.md
`)
  },
}

const builtin = [
  'dev', 'status', 'workspace', 'monorepo', 'e2e', 'health', 'logs',
  'check:api-contract', 'check:docs', 'openapi:json',
  'db:push', 'db:seed', 'db:studio', 'db:migrate', 'db:status', 'help',
]
if (cmd && commands[cmd]) commands[cmd]()
else if (cmd && !builtin.includes(cmd)) execSync(`pnpm ${cmd} ${args.join(' ')}`, { stdio: 'inherit', shell: true })
else commands.help()

/**
 * Fetch-based health probe used by unit tests. The CLI's `health` command
 * uses curl for fail-closed process behaviour; this helper mirrors it for
 * deterministic test injection.
 */
export async function runHealthCheck(
  urls,
  { fetchImpl = globalThis.fetch, logger = console, timeoutMs = 5000 } = {},
) {
  let healthy = true
  for (const url of urls) {
    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) })
      if (!response.ok) {
        logger.error(`FAIL: ${url} (HTTP ${response.status})`)
        healthy = false
        continue
      }
      const body = await response.text()
      if (body) logger.log(body)
      logger.log(` OK: ${url}`)
    } catch (error) {
      const detail = error instanceof Error ? ` (${error.message})` : ''
      logger.error(`FAIL: ${url}${detail}`)
      healthy = false
    }
  }
  if (!healthy) process.exitCode = 1
  return healthy
}
