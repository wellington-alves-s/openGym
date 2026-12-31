import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./api.js', () => ({ api: vi.fn(async () => ({})) }))

const { api } = await import('./api.js')
const c = await import('./agenda-api.js')

beforeEach(() => api.mockClear())

const call = () => { const [path, opts] = api.mock.calls.at(-1); return [opts?.method || 'GET', path, opts?.body && JSON.parse(opts.body)] }
const B = '/api/trainer/agenda'
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone

describe('agenda-api', () => {
  it('calls the five routes, writes carrying the time zone', async () => {
    const calls = [
      [() => c.getAgenda('2027-03-08', '2027-03-14'), 'GET', B + '?from=2027-03-08&to=2027-03-14', undefined],
      [() => c.putAppointment('a/1', { time: '07:00' }), 'PUT', B + '/a%2F1', { time: '07:00', tz }],
      [() => c.putDay('a/1', '2027-03-10', { st: null }), 'PUT', B + '/a%2F1/on/2027-03-10', { st: null, tz }],
      [() => c.deleteAppointment('a/1'), 'DELETE', B + '/a%2F1', undefined],
      [() => c.deleteAppointment('a/1', '2027-03-10'), 'DELETE', B + '/a%2F1?from=2027-03-10', undefined],
      [() => c.myAgenda(), 'GET', '/api/student/agenda', undefined]
    ]
    for (const [run, method, path, body] of calls) {
      await run()
      expect(call()).toEqual([method, path, body])
    }
  })
})
