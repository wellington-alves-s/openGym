// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/* The draft session behind the diet editor: loaded once per key, saved 800 ms after the last change
   with the revision the previous save returned; publish and restore go through run(). */
const api = vi.hoisted(() => ({ getDiet: vi.fn(), saveDietDraft: vi.fn(), getDietModel: vi.fn(), saveDietModel: vi.fn() }))
vi.mock('./trainer-api.js', () => api)

const { createDietDrafts, studentDietDrafts, dietModelDrafts } = await import('./diet-draft.js')
const { useStore } = await import('../store/useStore.js')
const { useUI } = await import('../store/useUI.js')
const { checkPlan } = await import('../../../api/diet.js')

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const plan = note => ({ until: null, note, menus: [{ id: 'm1', name: 'Menu 1', meals: [] }] })
const note = text => p => ({ ...p, note: text })
const tick = () => act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve() })
const wait = async ms => { act(() => { vi.advanceTimersByTime(ms) }); await tick() }
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }

let load, save, drafts, toast, roots
async function open(key = 'k1', from = drafts) {
  const seen = {}
  const Page = () => { seen.draft = from.use(key); return null }
  const root = createRoot(document.createElement('div'))
  roots.push(root)
  act(() => root.render(React.createElement(Page)))
  await tick()
  return { get draft() { return seen.draft }, leave: async () => { roots = roots.filter(r => r !== root); act(() => root.unmount()); await tick() } }
}
const change = (page, text) => act(() => page.draft.change(note(text)))
const sentNotes = () => save.mock.calls.map(c => [c[1].note, c[2]])

beforeEach(() => {
  vi.useFakeTimers()
  useStore.setState({ user: { id: 'u1' } })
  load = vi.fn(async () => ({ plan: plan('start'), rev: 5 }))
  save = vi.fn(async (key, p, rev) => ({ rev: rev + 1 }))
  drafts = createDietDrafts({ load: (...a) => load(...a), save: (...a) => save(...a) })
  toast = vi.fn()
  useUI.setState({ toast })
  roots = []
})
afterEach(() => { act(() => roots.forEach(r => r.unmount())); drafts.drop('k1'); vi.useRealTimers() })

describe('createDietDrafts', () => {
  it('loads once, turns several changes into one save and sends the returned revision next', async () => {
    const page = await open()
    expect(page.draft.status).toBe('ready')
    expect(page.draft.plan.note).toBe('start')
    change(page, 'a'); await wait(500)
    change(page, 'ab'); await wait(799)
    expect(save).not.toHaveBeenCalled()
    await wait(1)
    change(page, 'abc'); await wait(800)
    expect(sentNotes()).toEqual([['ab', 5], ['abc', 6]])
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('says loading, and failed with a retry when the load fails', async () => {
    load.mockRejectedValueOnce(new Error('offline'))
    const page = await open()
    expect(page.draft.status).toBe('failed')
    expect(page.draft.plan).toBeNull()
    await expect(drafts.run('k1', vi.fn())).rejects.toThrow()
    act(() => page.draft.retry()); await tick()
    expect(page.draft.status).toBe('ready')
  })

  it('keeps the text typed while a save was out: of the answer only the revision is kept', async () => {
    const out = deferred()
    save.mockImplementationOnce(() => out.promise)
    const page = await open()
    change(page, 'a'); await wait(800)
    change(page, 'ab')
    out.resolve({ rev: 6, plan: plan('server copy') }); await tick()
    await wait(800)
    expect(page.draft.plan.note).toBe('ab')
    expect(sentNotes()).toEqual([['a', 5], ['ab', 6]])
  })

  it('a 409 stops saving until reload, and run rejects without calling fn', async () => {
    save.mockRejectedValueOnce(Object.assign(new Error('conflict'), { status: 409 }))
    const page = await open()
    change(page, 'mine'); await wait(800)
    expect(page.draft.status).toBe('conflict')
    change(page, 'more'); await wait(2000)
    expect(save).toHaveBeenCalledTimes(1)
    const fn = vi.fn()
    await expect(drafts.run('k1', fn)).rejects.toMatchObject({ status: 409 })
    expect(fn).not.toHaveBeenCalled()
    act(() => page.draft.reload()); await tick()
    expect(page.draft.status).toBe('ready')
    expect(page.draft.plan.note).toBe('start')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('a change bound before reload does not reach the reloaded document', async () => {
    const page = await open()
    const stale = page.draft
    act(() => page.draft.reload()); await tick()
    act(() => stale.change(note('stale'))); await wait(2000)
    expect(page.draft.plan.note).toBe('start')
    expect(save).not.toHaveBeenCalled()
  })

  it('a run that goes through forgets the saves whose answer was lost', async () => {
    drafts = createDietDrafts({ load: (...a) => load(...a), save: (...a) => save(...a), held: e => ({ plan: e.data.plan, rev: 9 }) })
    const page = await open()
    const lost = Object.assign(new Error('lost'), { sent: plan('lost') })
    await act(async () => { await drafts.run('k1', () => Promise.reject(lost)).catch(() => {}) })
    await act(async () => { await drafts.run('k1', async rev => ({ rev: rev + 1 })) })
    save.mockRejectedValueOnce(Object.assign(new Error('conflict'), { status: 409, data: { plan: plan('lost') } }))
    change(page, 'mine'); await wait(800)
    expect(page.draft.status).toBe('conflict')
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('change() edits an open document from outside the page, and nothing when there is none', async () => {
    drafts.change('k1', note('nobody'))
    const page = await open()
    act(() => drafts.change('k1', note('outside'))); await wait(800)
    expect(page.draft.plan.note).toBe('outside')
    expect(sentNotes()).toEqual([['outside', 5]])
  })

  it('`same` says whether what the server holds is a save whose answer was lost', async () => {
    const same = vi.fn(() => true)
    drafts = createDietDrafts({ load: (...a) => load(...a), save: (...a) => save(...a), held: e => ({ plan: e.data.plan, rev: 9 }), same })
    save.mockRejectedValueOnce(new Error('lost')).mockRejectedValueOnce(Object.assign(new Error('conflict'), { status: 409, data: { plan: plan('theirs') } }))
    const page = await open()
    change(page, 'mine'); await wait(800)
    act(() => page.draft.retry()); await tick()
    expect(same).toHaveBeenCalledWith(plan('theirs'), JSON.stringify(plan('mine')))
    expect(page.draft.status).toBe('ready')
    expect(sentNotes().at(-1)).toEqual(['mine', 9])
  })

  it('a failed save is unsaved, and retry sends it', async () => {
    save.mockRejectedValueOnce(new Error('offline'))
    const page = await open()
    change(page, 'mine'); await wait(800)
    expect(page.draft.status).toBe('unsaved')
    await wait(5000)
    expect(save).toHaveBeenCalledTimes(1)
    act(() => page.draft.retry()); await tick()
    expect(page.draft.status).toBe('ready')
    expect(sentNotes()).toEqual([['mine', 5], ['mine', 5]])
  })

  it('leaving saves at once, and coming back reads the document afresh', async () => {
    const page = await open()
    change(page, 'mine')
    await page.leave()
    expect(sentNotes()).toEqual([['mine', 5]])
    await open()
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('leaving with a save that fails keeps the edit, and coming back sends it', async () => {
    save.mockRejectedValueOnce(new Error('offline'))
    const page = await open()
    change(page, 'mine')
    await page.leave()
    expect(toast).toHaveBeenCalledWith('Could not save. Try again.')
    const back = await open()
    expect(back.draft.plan.note).toBe('mine')
    expect(back.draft.status).toBe('unsaved')
    await wait(800)
    expect(back.draft.status).toBe('ready')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('run sends what is waiting first, and the next edit goes with the new revision', async () => {
    const page = await open()
    change(page, 'a')
    const fn = vi.fn(async rev => ({ rev: rev + 1 }))
    await act(() => drafts.run('k1', fn))
    expect(sentNotes()).toEqual([['a', 5]])
    expect(fn).toHaveBeenCalledWith(6)
    change(page, 'b'); await wait(800)
    expect(sentNotes()).toEqual([['a', 5], ['b', 7]])
    expect(page.draft.status).toBe('ready')
  })

  it('holds saves while publishing, and saves what was typed meanwhile afterwards', async () => {
    const out = deferred()
    const page = await open()
    let running
    await act(async () => { running = drafts.run('k1', () => out.promise) }); await tick()
    change(page, 'typed'); await wait(5000)
    expect(save).not.toHaveBeenCalled()
    window.dispatchEvent(new Event('pagehide'))
    expect(save).not.toHaveBeenCalled()
    await expect(drafts.run('k1', vi.fn())).rejects.toThrow()
    out.resolve({ rev: 9 }); await act(() => running); await tick()
    await wait(800)
    expect(page.draft.plan.note).toBe('typed')
    expect(sentNotes()).toEqual([['typed', 9]])
  })

  it('leaving while publishing saves what was typed once it is done', async () => {
    const out = deferred()
    const page = await open()
    let running
    await act(async () => { running = drafts.run('k1', () => out.promise) }); await tick()
    change(page, 'typed')
    await page.leave()
    expect(save).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()
    out.resolve({ rev: 9 }); await act(() => running); await tick()
    expect(sentNotes()).toEqual([['typed', 9]])
  })

  it('a restore through run puts the returned plan on screen without saving it back', async () => {
    const page = await open()
    await act(() => drafts.run('k1', async () => ({ rev: 8, plan: plan('restored') })))
    expect(page.draft.plan.note).toBe('restored')
    await wait(2000)
    expect(save).not.toHaveBeenCalled()
    change(page, 'next'); await wait(800)
    expect(sentNotes()).toEqual([['next', 8]])
  })

  it('does not call fn when what is waiting cannot be sent', async () => {
    save.mockRejectedValue(new Error('offline'))
    const page = await open()
    change(page, 'mine')
    const fn = vi.fn()
    await act(async () => { await expect(drafts.run('k1', fn)).rejects.toThrow() })
    expect(fn).not.toHaveBeenCalled()
    expect(page.draft.status).toBe('unsaved')
  })

  it('a 409 thrown by fn is a conflict; another failure releases the hold', async () => {
    const page = await open()
    await act(async () => { await expect(drafts.run('k1', async () => { throw Object.assign(new Error('x'), { status: 400 }) })).rejects.toThrow('x') })
    expect(page.draft.status).toBe('ready')
    change(page, 'a'); await wait(800)
    expect(save).toHaveBeenCalledTimes(1)
    await act(async () => { await expect(drafts.run('k1', async () => { throw Object.assign(new Error('y'), { status: 409 }) })).rejects.toMatchObject({ status: 409 }) })
    expect(page.draft.status).toBe('conflict')
    change(page, 'b'); await wait(2000)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('another account drops everything, a load, a save and a run under way included', async () => {
    const out = deferred()
    save.mockImplementationOnce(() => out.promise)
    const page = await open()
    change(page, 'mine'); await wait(800)
    const fn = vi.fn()
    let running
    await act(async () => { running = drafts.run('k1', fn); running.catch(() => {}) })
    load.mockImplementation(async () => ({ plan: plan('theirs'), rev: 1 }))
    act(() => { useStore.setState({ user: { id: 'u2' } }) }); await tick()
    out.resolve({ rev: 6 }); await tick()
    await expect(running).rejects.toThrow()
    expect(fn).not.toHaveBeenCalled()
    expect(page.draft.plan.note).toBe('theirs')
    await wait(2000)
    expect(save).toHaveBeenCalledTimes(1)
  })
})

describe('studentDietDrafts', () => {
  it('turns an empty server draft into a named first menu, and opening it saves nothing', async () => {
    api.getDiet.mockResolvedValue({ diet: { _rev: 0, draft: { plan: null, updated: 0 }, versions: [], current: null } })
    api.saveDietDraft.mockResolvedValue({ diet: { _rev: 1 } })
    const page = await open('s1', studentDietDrafts)
    expect(api.getDiet).toHaveBeenCalledWith('s1')
    expect(page.draft.plan.menus.map(m => m.name)).toEqual(['Menu 1'])
    expect(checkPlan(page.draft.plan)).toBeNull()
    await wait(5000)
    await page.leave()
    expect(api.saveDietDraft).not.toHaveBeenCalled()
    const again = await open('s1', studentDietDrafts)
    change(again, 'x'); await wait(800)
    expect(api.saveDietDraft).toHaveBeenCalledWith('s1', expect.objectContaining({ note: 'x' }), 0)
    studentDietDrafts.drop('s1')
  })
})

describe('a save whose answer was lost', () => {
  const lost = () => new Error('The server did not answer in time.')
  const held = (p, rev) => Object.assign(new Error('conflict'), { status: 409, data: { diet: { _rev: rev, draft: { plan: p } } } })
  // The server as diet-routes.js answers: it keeps what it takes, and refuses a stale revision with what it holds.
  function server(save) {
    const s = { rev: 0, plan: plan('start'), down: [] }
    save.mockImplementation(async (id, p, rev) => {
      if (rev !== s.rev) throw held(s.plan, s.rev)
      const fail = s.down.shift()
      s.rev++; s.plan = JSON.parse(JSON.stringify(p))
      if (fail === 'after') throw lost()
      return { diet: { _rev: s.rev } }
    })
    api.getDiet.mockImplementation(async () => ({ diet: { _rev: s.rev, draft: { plan: s.plan } } }))
    return s
  }
  beforeEach(() => { api.saveDietDraft.mockReset(); api.getDiet.mockReset() })
  afterEach(() => studentDietDrafts.drop('s2'))

  it('is taken up: the next save goes on from what the server holds, with what was typed since', async () => {
    const s = server(api.saveDietDraft)
    s.down = ['after']   // stored but not answered
    const page = await open('s2', studentDietDrafts)
    change(page, 'a'); await wait(800)
    api.saveDietDraft.mockRejectedValueOnce(lost())   // then offline: this one never arrives
    change(page, 'ab'); await wait(800)
    expect(page.draft.status).toBe('unsaved')
    change(page, 'abc'); await wait(800)
    expect(page.draft.status).toBe('ready')
    expect(s.plan.note).toBe('abc')
    expect(toast).not.toHaveBeenCalled()
  })

  it('is a conflict when the server holds something else, and says so in a toast', async () => {
    const s = server(api.saveDietDraft)
    s.down = ['after']
    const page = await open('s2', studentDietDrafts)
    change(page, 'a'); await wait(800)
    s.rev = 9; s.plan = plan('theirs')
    change(page, 'ab'); await wait(800)
    expect(page.draft.status).toBe('conflict')
    expect(toast).toHaveBeenCalledWith('The meal plan changed somewhere else')
    expect(s.plan.note).toBe('theirs')
    expect(api.saveDietDraft).toHaveBeenCalledTimes(2)
  })

  it('is retried once only', async () => {
    api.getDiet.mockResolvedValue({ diet: { _rev: 0, draft: { plan: plan('start') } } })
    api.saveDietDraft.mockRejectedValueOnce(lost()).mockRejectedValue(held(plan('a'), 1))
    const page = await open('s2', studentDietDrafts)
    change(page, 'a'); await wait(800)
    change(page, 'ab'); await wait(800)
    expect(page.draft.status).toBe('conflict')
    expect(api.saveDietDraft).toHaveBeenCalledTimes(3)
  })

  it('of a diet model is taken up too, and its new name is left alone', async () => {
    const lostPlan = plan('a')
    api.getDietModel.mockResolvedValue({ model: { id: 'd', name: 'Old', _rev: 1, plan: plan('start') } })
    api.saveDietModel.mockRejectedValueOnce(lost())
      .mockRejectedValueOnce(Object.assign(new Error('x'), { status: 409, data: { model: { id: 'd', name: 'Renamed elsewhere', _rev: 3, plan: lostPlan } } }))
      .mockResolvedValue({ model: { _rev: 4 } })
    const page = await open('d', dietModelDrafts)
    change(page, 'a'); await wait(800)
    change(page, 'ab'); await wait(800)
    expect(page.draft.status).toBe('ready')
    expect(api.saveDietModel.mock.calls.at(-1)).toEqual(['d', { plan: plan('ab'), _rev: 3 }])   // no name goes up
    dietModelDrafts.drop('d')
  })

  it('a 409 from publish with nothing pending still marks later edits, so leaving warns', async () => {
    const page = await open()
    await act(async () => { await expect(drafts.run('k1', async () => { throw held(plan('start'), 5) })).rejects.toThrow() })
    expect(toast).toHaveBeenCalledWith('The meal plan changed somewhere else')
    toast.mockClear()
    change(page, 'typed after')
    await page.leave()
    expect(toast).toHaveBeenCalledWith('The meal plan changed somewhere else')
    expect(save).not.toHaveBeenCalled()
  })
})

describe('whenSaved', () => {
  it('sends what waits and forgets a session nobody has open; resolves with none', async () => {
    await drafts.whenSaved('k1')
    const page = await open()
    change(page, 'a')
    await act(async () => { await drafts.whenSaved('k1') })
    expect(sentNotes()).toEqual([['a', 5]])
    expect(drafts.has('k1')).toBe(true)
  })

  it('rejects while the edits cannot be sent, keeping them for the next try', async () => {
    save.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'))
    const page = await open()
    change(page, 'a')
    await page.leave()
    expect(drafts.has('k1')).toBe(true)
    await act(async () => { await expect(drafts.whenSaved('k1')).rejects.toThrow('Could not save') })
    await act(async () => { await drafts.whenSaved('k1') })
    expect(drafts.has('k1')).toBe(false)
  })
})
