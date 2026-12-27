import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./api.js', () => ({ api: vi.fn(async () => ({})) }))

const { api } = await import('./api.js')
const c = await import('./cashbook-api.js')

beforeEach(() => api.mockClear())

const call = () => { const [path, opts] = api.mock.calls.at(-1); return [opts?.method || 'GET', path, opts?.body && JSON.parse(opts.body)] }
const B = '/api/trainer/cashbook'

describe('cashbook-api', () => {
  it('calls the five routes', async () => {
    const calls = [
      [() => c.getCashbook(), 'GET', B, undefined],
      [() => c.putEntry('e/1', { amount: 1 }), 'PUT', B + '/entries/e%2F1', { amount: 1 }],
      [() => c.deleteEntry('e/1'), 'DELETE', B + '/entries/e%2F1', undefined],
      [() => c.putCategory('c/1', { name: 'N' }), 'PUT', B + '/categories/c%2F1', { name: 'N' }],
      [() => c.deleteCategory('c/1'), 'DELETE', B + '/categories/c%2F1', undefined]
    ]
    for (const [run, method, path, body] of calls) {
      await run()
      expect(call()).toEqual([method, path, body])
    }
  })
})
