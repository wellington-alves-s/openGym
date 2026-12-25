import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ getNotes: vi.fn(), saveNotes: vi.fn(), toast: vi.fn(), listeners: [] }))
vi.mock('./trainer-api.js', () => ({ getNotes: mocks.getNotes, saveNotes: mocks.saveNotes }))
vi.mock('../store/useStore.js', () => ({ useStore: { subscribe: fn => mocks.listeners.push(fn) } }))
vi.mock('../store/useUI.js', () => ({ useUI: { getState: () => ({ toast: mocks.toast }) } }))

const { flushNotes, notesOf, openNotes, typeNotes } = await import('./student-notes.js')
const CHANGED = 'These notes changed on another device. The newer text is shown.'
const signOut = () => mocks.listeners.forEach(fn => fn({ user: null }, { user: { id: 't1' } }))
const conflict = (text, _rev) => Object.assign(new Error('x'), { status: 409, data: { notes: { text, _rev } } })
const defer = () => { let resolve, reject; const p = new Promise((a, b) => { resolve = a; reject = b }); return { p, resolve, reject } }

beforeEach(async () => {
  signOut()
  mocks.getNotes.mockReset().mockResolvedValue({ text: 'old', _rev: 3 })
  mocks.saveNotes.mockReset().mockImplementation(async (sid, text, rev) => ({ text, _rev: rev + 1 }))
  mocks.toast.mockReset()
  await openNotes('a')
})

describe('private notes', () => {
  it('saves what changed, each time with the revision the last save returned', async () => {
    await flushNotes('a')
    expect(mocks.saveNotes).not.toHaveBeenCalled()
    typeNotes('a', 'one'); await flushNotes('a')
    typeNotes('a', 'two'); await flushNotes('a')
    expect(mocks.saveNotes.mock.calls).toEqual([['a', 'one', 3], ['a', 'two', 4]])
  })

  it('sends one save at a time, then what was typed meanwhile', async () => {
    const out = defer()
    mocks.saveNotes.mockReturnValueOnce(out.p)
    typeNotes('a', 'one'); const first = flushNotes('a')
    typeNotes('a', 'one two'); flushNotes('a')
    expect(mocks.saveNotes).toHaveBeenCalledTimes(1)
    out.resolve({ text: 'one', _rev: 4 }); await first
    expect(mocks.saveNotes.mock.calls[1]).toEqual(['a', 'one two', 4])
  })

  it('coming back while a save is out does not read the text from before it', async () => {
    const out = defer()
    mocks.saveNotes.mockReturnValueOnce(out.p)
    typeNotes('a', 'one'); const saving = flushNotes('a')
    await openNotes('a')
    expect(notesOf('a').text).toBe('one')
    out.resolve({ text: 'one', _rev: 4 }); await saving
    expect(notesOf('a')).toMatchObject({ text: 'one', rev: 4 })
    expect(mocks.getNotes).toHaveBeenCalledTimes(1)
  })

  it('a conflict takes the text of the server and says so', async () => {
    mocks.saveNotes.mockRejectedValueOnce(conflict('theirs', 9))
    typeNotes('a', 'mine'); await flushNotes('a')
    expect(notesOf('a')).toMatchObject({ text: 'theirs', rev: 9 })
    expect(mocks.toast).toHaveBeenCalledWith(CHANGED)
  })

  it('a save that failed keeps the text, also for the next visit, and can be sent again', async () => {
    mocks.saveNotes.mockRejectedValueOnce(new Error('offline'))
    typeNotes('a', 'mine'); await flushNotes('a')
    expect(mocks.toast).toHaveBeenCalledWith('Could not save. Try again.')
    await openNotes('a')
    expect(notesOf('a')).toMatchObject({ text: 'mine', status: 'unsaved' })
    await flushNotes('a')
    expect(mocks.saveNotes.mock.calls[1]).toEqual(['a', 'mine', 3])
  })

  it('a save that landed without its answer is no conflict with oneself', async () => {
    mocks.saveNotes.mockRejectedValueOnce(new Error('timeout')).mockRejectedValueOnce(conflict('mine', 4))
    typeNotes('a', 'mine'); await flushNotes('a')
    typeNotes('a', 'mine and more'); await flushNotes('a')
    expect(mocks.saveNotes.mock.calls[2]).toEqual(['a', 'mine and more', 4])
    expect(notesOf('a')).toMatchObject({ text: 'mine and more', rev: 5 })
    expect(mocks.toast).not.toHaveBeenCalledWith(CHANGED)
  })

  it('an older read never replaces what was typed after a newer one', async () => {
    const slow = defer()
    mocks.getNotes.mockReturnValueOnce(slow.p)
    const first = openNotes('a')
    await openNotes('a')
    typeNotes('a', 'typed')
    slow.resolve({ text: 'older', _rev: 1 }); await first
    expect(notesOf('a')).toMatchObject({ text: 'typed', rev: 3 })
  })

  it('signing out forgets everything, unsent text included, and sends nothing more', async () => {
    typeNotes('a', 'mine')
    signOut()
    await flushNotes('a')
    expect(notesOf('a')).toBeUndefined()
    expect(mocks.saveNotes).not.toHaveBeenCalled()
  })

  it('says when they could not be read', async () => {
    mocks.getNotes.mockRejectedValueOnce(new Error('offline'))
    await openNotes('b')
    expect(notesOf('b').status).toBe('failed')
    await openNotes('b')
    expect(notesOf('b')).toMatchObject({ status: 'ready', text: 'old' })
  })
})
