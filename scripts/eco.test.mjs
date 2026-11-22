import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { runHealthCheck } from './eco.js'

const makeLogger = () => ({
  log: vi.fn(),
  error: vi.fn(),
})

afterEach(() => {
  process.exitCode = undefined
})

describe('pnpm eco health', () => {
  it('registers the eco CLI from the repository root package script', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    expect(pkg.scripts.eco).toBe('node scripts/eco.js')
  })

  it('returns success when every required health endpoint responds with 2xx', async () => {
    const logger = makeLogger()
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '{"status":"ok"}',
    })

    const result = await runHealthCheck(
      ['http://localhost:3000/health', 'http://localhost:3001/health'],
      { fetchImpl, logger },
    )

    expect(result).toBe(true)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(logger.error).not.toHaveBeenCalled()
    expect(process.exitCode).toBeUndefined()
  })

  it('fails the process when any required endpoint is non-2xx', async () => {
    const logger = makeLogger()
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 503, text: async () => 'unavailable' })
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => 'ok' })

    const result = await runHealthCheck(
      ['http://localhost:3000/health', 'http://localhost:3001/health'],
      { fetchImpl, logger },
    )

    expect(result).toBe(false)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(logger.error).toHaveBeenCalledWith('FAIL: http://localhost:3000/health (HTTP 503)')
    expect(process.exitCode).toBe(1)
  })

  it('checks remaining endpoints after a connection failure and returns non-zero', async () => {
    const logger = makeLogger()
    const fetchImpl = vi.fn()
      .mockRejectedValueOnce(new Error('connection refused'))
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => 'ok' })

    const result = await runHealthCheck(
      ['http://localhost:3000/health', 'http://localhost:3001/health'],
      { fetchImpl, logger },
    )

    expect(result).toBe(false)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(logger.error).toHaveBeenCalledWith(
      'FAIL: http://localhost:3000/health (connection refused)',
    )
    expect(process.exitCode).toBe(1)
  })
})
