import { describe, expect, it, vi } from 'vitest'
import { syncDiet } from './diet-sync.js'

const PLAN = { menus: [] }
const fail = extra => () => Promise.reject(Object.assign(new Error('x'), extra))
const make = ({ held = null, rev = { v: 2 }, diet = { v: 2, plan: PLAN }, write } = {}) => {
  let rec = held
  const d = {
    fetchRev: vi.fn(typeof rev === 'function' ? rev : async () => rev),
    fetchDiet: vi.fn(typeof diet === 'function' ? diet : async () => diet),
    cache: { read: () => rec, write: vi.fn(write || (r => { rec = r })), clear: vi.fn(() => { rec = null }) },
    notify: vi.fn(),
  }
  return d
}
const OLD = { v: 1, plan: PLAN }

describe('syncDiet', () => {
  it('downloads, keeps and announces a new version', async () => {
    const d = make({ held: OLD })
    expect(await syncDiet(d)).toBe('applied')
    expect(d.cache.read()).toEqual({ v: 2, plan: PLAN })
    expect(d.notify).toHaveBeenCalledWith(2)
  })

  it('does not download the version it holds', async () => {
    const d = make({ held: { v: 2, plan: PLAN } })
    expect(await syncDiet(d)).toBe('same')
    expect(d.fetchDiet).not.toHaveBeenCalled()
    expect(d.notify).not.toHaveBeenCalled()
  })

  it.each([
    ['rev says there is no plan', { rev: { v: null } }],
    ['the plan answer says so', { diet: { v: null } }],
    ['rev answers 404', { rev: fail({ status: 404 }) }],
    ['the plan answers 404', { diet: fail({ status: 404 }) }],
  ])('takes the plan away when %s', async (_, opts) => {
    const d = make({ held: OLD, ...opts })
    expect(await syncDiet(d)).toBe('removed')
    expect(d.cache.read()).toBeNull()
    expect(d.notify).not.toHaveBeenCalled()
  })

  it('has nothing to say to a student who never had a plan', async () => {
    expect(await syncDiet(make({ rev: { v: null } }))).toBe('same')
    expect(await syncDiet(make({ rev: fail({ status: 404 }) }))).toBe('same')
  })

  it.each([
    ['no network', { rev: () => Promise.reject(new TypeError('Failed to fetch')) }],
    ['a timeout', { rev: fail({ code: 'timeout' }) }],
    ['a server error', { rev: fail({ status: 500 }) }],
    ['a failed download', { diet: fail({ status: 500 }) }],
    ['an unreadable rev', { rev: {} }],
    ['an answer without a plan', { diet: { v: 2 } }],
    ['an answer without a version', { diet: { plan: PLAN } }],
  ])('keeps the plan on %s', async (_, opts) => {
    const d = make({ held: OLD, ...opts })
    expect(await syncDiet(d)).toBe('offline')
    expect(d.cache.read()).toEqual(OLD)
    expect(d.cache.clear).not.toHaveBeenCalled()
    expect(d.notify).not.toHaveBeenCalled()
  })

  it('does not announce a plan the device could not keep', async () => {
    const d = make({ held: OLD, write: () => {} })
    expect(await syncDiet(d)).toBe('offline')
    expect(d.notify).not.toHaveBeenCalled()
  })
})
