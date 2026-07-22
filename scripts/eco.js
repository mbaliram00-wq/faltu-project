#!/usr/bin/env node
import { execSync, spawn } from 'node:child_process'
import { argv, exit } from 'node:process'

const [, , cmd, ...args] = argv

const commands = {
  gate() {
    try {
      execSync('concurrently -n typecheck,test,lint -c blue,green,yellow "pnpm typecheck" "pnpm test" "pnpm lint"', { stdio: 'inherit' })
      execSync('pnpm build', { stdio: 'inherit' })
    } catch { exit(1) }
  },

  dev() {
    spawn('pnpm', ['--filter', '@faltu/monolith', 'dev'], { stdio: 'inherit', shell: true })
    spawn('pnpm', ['--filter', '@faltu/ws-gateway', 'dev'], { stdio: 'inherit', shell: true })
  },

  help() {
    console.log(`
Usage: pnpm eco <command>

Commands:
  gate      Run pre-push checks (typecheck + test + lint in parallel, then build)
  dev       Start monolith (:3000) + WS gateway (:3001) with hot-reload
  help      Show this help
`)
  },
}

if (cmd && commands[cmd]) commands[cmd](); else commands.help()
