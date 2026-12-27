// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CategoriesSheet from './CategoriesSheet.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/* The trainer's own cash categories: added, renamed and deleted; the built-in ones are only listed. */
const mocks = vi.hoisted(() => ({ putCategory: vi.fn(), deleteCategory: vi.fn(), toast: vi.fn(), confirmSheet: vi.fn() }))
vi.mock('../lib/cashbook-api.js', () => Object.fromEntries(
  ['putCategory', 'deleteCategory'].map(k => [k, (...a) => mocks[k](...a)])))
vi.mock('../store/useUI.js', () => ({ useUI: { getState: () => ({ toast: (...a) => mocks.toast(...a) }) } }))
vi.mock('../sheets.jsx', () => ({ confirmSheet: (...a) => mocks.confirmSheet(...a) }))

const OWN = { id: 'cat00000001', type: 'out', name: 'Mats' }
const spent = id => ({ id, type: 'out', amount: 100, date: '2026-12-01', category: OWN.id, description: '' })
const BOOK = { categories: [OWN], entries: [spent('entry0000001'), spent('entry0000002')] }

const mounted = []
function mount(el) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push({ root, host })
  act(() => root.render(el))
  return host
}
const settle = () => act(() => new Promise(r => setTimeout(r, 0)))
// `onStale` reads the book again; null stands for a read that failed too.
const sheet = (book = BOOK, onStale = vi.fn(async () => null)) => {
  const onSaved = vi.fn()
  return { onSaved, onStale, host: mount(<CategoriesSheet book={book} onSaved={onSaved} onStale={onStale} close={() => {}} />) }
}
const buttons = (el, text) => [...el.querySelectorAll('button')].filter(b => b.textContent === text)
const press = async (el, text) => { const b = buttons(el, text)[0]; expect(b, text).toBeTruthy(); act(() => b.click()); await settle() }
const item = (host, name) => [...host.querySelectorAll('li')].find(li => li.querySelector('span').textContent === name)
const names = host => [...host.querySelectorAll('li span')].map(x => x.textContent)
const field = host => host.querySelector('[aria-label="Name"]')
const alert = host => host.querySelector('[role="alert"]')?.textContent
function type(el, value) {
  act(() => {
    Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const submit = async host => { act(() => { host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }); await settle() }
const add = async (host, name) => { type(field(host), name); await submit(host) }
const confirm = async () => { act(() => { mocks.confirmSheet.mock.calls.at(-1)[0].onConfirm() }); await settle() }
const lost = () => new TypeError('Failed to fetch')
// The server's answer: BOOK with the write applied.
const echo = async (id, body) => ({ cashbook: { ...BOOK, categories: [...BOOK.categories.filter(c => c.id !== id), { id, ...body }] } })
const sentIds = () => mocks.putCategory.mock.calls.map(c => c[0])

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset()
  mocks.putCategory.mockImplementation(echo)
})
afterEach(() => { act(() => { mounted.splice(0).forEach(({ root, host }) => { root.unmount(); host.remove() }) }) })

describe('CategoriesSheet', () => {
  it('creates, renames and deletes an own category', async () => {
    const { host, onSaved } = sheet()
    await add(host, '  Fuel  ')
    expect(mocks.putCategory).toHaveBeenLastCalledWith(expect.stringMatching(/^[0-9a-f]{32}$/), { type: 'out', name: 'Fuel' })
    expect(names(host)).toContain('Fuel')
    expect(field(host).value).toBe('')
    expect(onSaved).toHaveBeenCalledTimes(1)

    act(() => buttons(item(host, 'Mats'), 'Edit')[0].click())
    expect(field(host).value).toBe('Mats')
    await add(host, 'Mat hire')
    expect(mocks.putCategory).toHaveBeenLastCalledWith(OWN.id, { type: 'out', name: 'Mat hire' })
    expect(names(host)).toContain('Mat hire')
    expect(buttons(host, 'Add')).toHaveLength(1)

    mocks.deleteCategory.mockResolvedValue({ cashbook: { categories: [], entries: [] } })
    await press(item(host, 'Mat hire'), 'Delete')
    expect(mocks.deleteCategory).not.toHaveBeenCalled()
    await confirm()
    expect(mocks.deleteCategory).toHaveBeenCalledWith(OWN.id)
    expect(names(host)).not.toContain('Mat hire')
    expect(onSaved).toHaveBeenLastCalledWith({ categories: [], entries: [] })
  })

  it('offers nothing on a built-in one, and shows one kind at a time', async () => {
    const { host } = sheet()
    expect(item(host, 'Gym rent').querySelectorAll('button')).toHaveLength(0)
    expect(item(host, 'Other').querySelectorAll('button')).toHaveLength(0)
    expect([...item(host, 'Mats').querySelectorAll('button')].map(b => b.textContent)).toEqual(['Edit', 'Delete'])
    await press(host, 'Income')
    expect(names(host)).toEqual(['Single classes', 'Other'])
    await add(host, 'Events')
    expect(mocks.putCategory.mock.calls[0][1]).toEqual({ type: 'in', name: 'Events' })
  })

  it('leaves the rename when the kind changes', async () => {
    const { host } = sheet()
    act(() => buttons(item(host, 'Mats'), 'Edit')[0].click())
    await press(host, 'Income')
    expect(field(host).value).toBe('')
    await add(host, 'Events')
    expect(sentIds()[0]).not.toBe(OWN.id)
  })

  it('says how many entries move before deleting a used one', async () => {
    const { host } = sheet()
    await press(item(host, 'Mats'), 'Delete')
    const asked = mocks.confirmSheet.mock.calls[0][0]
    expect(asked.title).toBe('Delete the category Mats?')
    expect(asked.message).toBe('Its entries (2) move to Other.')
  })

  it('says nothing of entries for an unused one', async () => {
    const { host } = sheet({ categories: [OWN], entries: [] })
    await press(item(host, 'Mats'), 'Delete')
    expect(mocks.confirmSheet.mock.calls[0][0].message).toBeUndefined()
  })

  it('keeps the id when an add is tried again, and takes a new one after it', async () => {
    mocks.putCategory.mockRejectedValueOnce(lost())
    const { host } = sheet()
    await add(host, 'Fuel')
    expect(alert(host)).toBe('Could not save. Try again.')
    expect(field(host).value).toBe('Fuel')
    await submit(host)
    await add(host, 'Rope')
    const [first, again, next] = sentIds()
    expect(again).toBe(first)
    expect(next).not.toBe(first)
  })

  it('does not reuse the id of a lost add for the other kind', async () => {
    mocks.putCategory.mockRejectedValueOnce(lost())
    const { host } = sheet()
    await add(host, 'Fuel')
    await press(host, 'Income')
    await add(host, 'Events')
    const [first, other] = sentIds()
    expect(other).not.toBe(first)
  })

  it('does not rename a lost add that a later answer brings', async () => {
    const { host } = sheet()
    mocks.putCategory.mockImplementationOnce(async () => { throw lost() })
    await add(host, 'Fuel')
    const [id] = sentIds()
    mocks.deleteCategory.mockResolvedValue({ cashbook: { categories: [{ id, type: 'out', name: 'Fuel' }], entries: [] } })
    await press(item(host, 'Mats'), 'Delete')
    await confirm()
    expect(field(host).value).toBe('')   // saved after all: Add again would make a second one
    await add(host, 'Rope')
    expect(sentIds()[1]).not.toBe(id)
  })

  it('reads the book again after a lost add, which shows it and gives the next one its own id', async () => {
    mocks.putCategory.mockRejectedValueOnce(lost())
    const onStale = vi.fn(async () => ({ ...BOOK, categories: [OWN, { id: sentIds()[0], type: 'out', name: 'Fuel' }] }))
    const { host } = sheet(BOOK, onStale)
    await add(host, 'Fuel')
    expect(onStale).toHaveBeenCalledTimes(1)
    expect(names(host)).toContain('Fuel')
    expect(field(host).value).toBe('')
    expect(alert(host)).toBeUndefined()
    await add(host, 'Rope')
    expect(sentIds()[1]).not.toBe(sentIds()[0])
  })

  it('reads the book again after a lost delete, and leaves the rename of what is gone', async () => {
    mocks.deleteCategory.mockRejectedValue(lost())
    const { host } = sheet(BOOK, vi.fn(async () => ({ categories: [], entries: [] })))
    act(() => buttons(item(host, 'Mats'), 'Edit')[0].click())
    await press(item(host, 'Mats'), 'Delete')
    await confirm()
    expect(names(host)).not.toContain('Mats')
    expect(field(host).value).toBe('')
    expect(buttons(host, 'Add')).toHaveLength(1)
    expect(alert(host)).toBe('Could not save. Try again.')
  })

  it('refuses an empty name', async () => {
    const { host } = sheet()
    await add(host, '   ')
    expect(alert(host)).toBe('Enter a name')
    expect(mocks.putCategory).not.toHaveBeenCalled()
  })

  it('shows a refusal in the reader language', async () => {
    mocks.putCategory.mockRejectedValue(Object.assign(new Error('too many categories'), { status: 400, data: { code: 'too-many-categories' } }))
    const { host, onSaved } = sheet()
    await add(host, 'Fuel')
    expect(alert(host)).toBe('Up to 30 categories of each kind.')
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('does one thing at a time, and asks nothing while a request is out', async () => {
    mocks.putCategory.mockReturnValue(new Promise(() => {}))
    const { host } = sheet()
    await add(host, 'Fuel')
    await submit(host)
    await press(item(host, 'Mats'), 'Delete')
    await press(item(host, 'Mats'), 'Edit')
    await press(host, 'Income')
    expect(mocks.putCategory).toHaveBeenCalledTimes(1)
    expect(mocks.confirmSheet).not.toHaveBeenCalled()
    expect(field(host).value).toBe('Fuel')
    expect(names(host)).toContain('Mats')
  })

  it('toasts a failure that arrives after the sheet was dismissed', async () => {
    let fail
    mocks.putCategory.mockReturnValue(new Promise((_, r) => { fail = r }))
    const { host, onStale } = sheet()
    await add(host, 'Fuel')
    act(() => { mounted[0].root.unmount() })
    mounted.splice(0)
    await act(async () => { fail(lost()) })
    expect(mocks.toast).toHaveBeenCalledWith('Could not save. Try again.')
    expect(onStale).toHaveBeenCalledTimes(1)   // My cash's list may be behind
    host.remove()
  })
})
