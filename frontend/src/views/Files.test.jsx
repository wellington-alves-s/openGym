// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { listFiles, sendFile, fetchFile, removeFile } from '../lib/files-api.js'
import { preparePick } from '../lib/files.js'
import { shareFile } from '../lib/mobile.js'
import { confirmSheet } from '../sheets.jsx'
import FilesView from '../components/FilesView.jsx'
import FileAddSheet from '../components/FileAddSheet.jsx'
import FileViewSheet, { saveFile } from '../components/FileViewSheet.jsx'
import Files from './Files.jsx'

const env = vi.hoisted(() => ({ mobile: false }))
vi.mock('../lib/files-api.js', () => ({ listFiles: vi.fn(), sendFile: vi.fn(), fetchFile: vi.fn(), removeFile: vi.fn() }))
vi.mock('../lib/files.js', async load => ({ ...(await load()), preparePick: vi.fn(async f => ({ blob: f, mime: 'application/pdf' })) }))
vi.mock('../lib/mobile.js', async load => ({ ...(await load()), get MOBILE() { return env.mobile }, shareFile: vi.fn() }))
vi.mock('../sheets.jsx', () => ({ confirmSheet: vi.fn() }))
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const file = (id, over = {}) => ({ id, name: 'Hemograma', category: 'exam', by: 'trainer', type: 'pdf', size: 2048, at: Date.now(), ...over })
const list = (...files) => ({ files, bytes: 0, count: files.length })

let host, root, at
const toast = vi.fn(), openSheet = vi.fn()
beforeEach(() => {
  vi.resetAllMocks()
  preparePick.mockImplementation(async f => ({ blob: f, mime: 'application/pdf' }))
  env.mobile = false
  useUI.setState({ toast, openSheet })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks() })

const show = node => act(async () => root.render(node))
const text = () => host.textContent
const button = label => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === label || b.getAttribute('aria-label') === label)
const click = el => act(async () => el.click())
const rows = () => [...host.querySelectorAll('li [role="button"]')]
const type = value => act(async () => {
  const field = host.querySelector('input[aria-label="File name"]')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, value)
  field.dispatchEvent(new Event('input', { bubbles: true }))
})
const pick = async (name = 'exame.pdf') => {
  const input = host.querySelector('input[type=file]')
  Object.defineProperty(input, 'files', { value: [new File(['%PDF-'], name)], configurable: true })
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
}

describe('FilesView', () => {
  it('lists by category, says who sent each, and lets the student delete any', async () => {
    listFiles.mockResolvedValue({ files: [file('a'), file('b', { name: 'Plan', category: 'diet', by: 'student' })], bytes: 4096, count: 2 })
    await show(<FilesView sid="s1" role="student" canAdd />)
    expect(text().indexOf('Meal plan')).toBeLessThan(text().indexOf('Exams'))
    expect(text()).toContain('From your trainer')
    expect(text()).toContain('Sent by you')
    expect(button('Delete: Hemograma.pdf')).toBeTruthy()
    expect(button('Delete: Plan.pdf')).toBeTruthy()
    expect(button('Add file')).toBeTruthy()
  })

  it('a student with no trainer reads and deletes but cannot add', async () => {
    listFiles.mockResolvedValue({ files: [file('a')], bytes: 2048, count: 1 })
    await show(<FilesView sid="s1" role="student" canAdd={false} />)
    expect(button('Delete: Hemograma.pdf')).toBeTruthy()
    expect(button('Add file')).toBeUndefined()
  })

  it('the trainer deletes only what they sent', async () => {
    listFiles.mockResolvedValue({ files: [file('a'), file('b', { name: 'Mine', by: 'student' })], bytes: 4096, count: 2 })
    await show(<FilesView sid="s1" role="trainer" canAdd />)
    expect(button('Delete: Hemograma.pdf')).toBeTruthy()
    expect(button('Delete: Mine.pdf')).toBeUndefined()
    expect(text()).toContain('From your student')
  })

  it('a list that cannot be read offers to try again', async () => {
    listFiles.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ files: [], bytes: 0, count: 0 })
    await show(<FilesView sid="s1" role="student" canAdd />)
    expect(text()).toContain('Could not load')
    await act(async () => button('Try again').click())
    expect(text()).toContain('No files yet')
  })

  it('deletes only after the question, then reads the list again', async () => {
    listFiles.mockResolvedValueOnce(list(file('a'))).mockResolvedValue(list())
    removeFile.mockResolvedValue({ ok: true })
    await show(<FilesView sid="s1" role="student" canAdd />)
    await click(button('Delete: Hemograma.pdf'))
    expect(removeFile).not.toHaveBeenCalled()
    await act(async () => { await confirmSheet.mock.calls[0][0].onConfirm() })
    expect(removeFile).toHaveBeenCalledWith('s1', 'a')
    expect(text()).toContain('No files yet')
  })

  it('a PDF is downloaded, an image opens a sheet, and a second tap meanwhile is ignored', async () => {
    listFiles.mockResolvedValue(list(file('a'), file('b', { name: 'Foto', type: 'jpg', at: 1 })))
    let done
    fetchFile.mockReturnValueOnce(new Promise(r => { done = r })).mockResolvedValue(new Blob(['x']))
    const saved = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { saved.push(this.download) })
    const revoked = vi.spyOn(URL, 'revokeObjectURL')
    await show(<FilesView sid="s1" role="student" canAdd />)
    await click(rows()[0])
    await click(rows()[0])
    await click(rows()[1])
    expect(fetchFile).toHaveBeenCalledTimes(1)
    await act(async () => done(new Blob(['x'])))
    expect(saved).toEqual(['Hemograma.pdf'])
    expect(revoked).toHaveBeenCalledTimes(1)
    expect(openSheet).not.toHaveBeenCalled()
    await click(rows()[1])
    expect(openSheet).toHaveBeenCalledTimes(1)
    expect(saved).toHaveLength(1)
  })

  it('a file that cannot be fetched says it could not load, not that it could not save', async () => {
    listFiles.mockResolvedValue(list(file('a')))
    fetchFile.mockRejectedValue(new Error('offline'))
    await show(<FilesView sid="s1" role="student" canAdd />)
    await click(rows()[0])
    expect(toast).toHaveBeenCalledWith('Could not load')
  })

  it("a delete that ends after the student changed leaves the new student's list alone", async () => {
    let gone, second
    listFiles.mockImplementation(sid => sid === 's1' ? Promise.resolve(list(file('a'))) : new Promise(r => { second = r }))
    removeFile.mockReturnValue(new Promise(r => { gone = r }))
    await show(<FilesView sid="s1" role="trainer" canAdd />)
    await click(button('Delete: Hemograma.pdf'))
    let deleting
    await act(async () => { deleting = confirmSheet.mock.calls[0][0].onConfirm() })
    await show(<FilesView sid="s2" role="trainer" canAdd />)
    await act(async () => { gone({ ok: true }); await deleting })
    await act(async () => second(list(file('b', { name: 'Outro' }))))
    expect(text()).toContain('Outro.pdf')
    expect(text()).not.toContain('Hemograma')
    expect(listFiles.mock.calls.map(c => c[0])).toEqual(['s1', 's2'])
  })

  const hide = state => vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
  const focus = () => act(async () => { window.dispatchEvent(new Event('focus')) })
  const visible = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')) })

  it('reads again when the window is focused or shown again, not while hidden', async () => {
    listFiles.mockResolvedValueOnce(list(file('a'))).mockResolvedValue(list(file('a'), file('b', { name: 'Nova' })))
    await show(<FilesView sid="s1" role="student" canAdd />)
    hide('hidden')
    await visible()
    expect(listFiles).toHaveBeenCalledTimes(1)
    hide('visible')
    await visible()
    expect(text()).toContain('Nova.pdf')
    await focus()
    expect(listFiles).toHaveBeenCalledTimes(3)
    await show(<FilesView sid="s2" role="student" canAdd />)
    listFiles.mockClear()
    await focus()
    expect(listFiles.mock.calls).toEqual([['s2']])
    await show(null)
    await focus()
    await visible()
    expect(listFiles).toHaveBeenCalledTimes(1)
  })

  it('a background read that fails keeps the list on screen', async () => {
    listFiles.mockResolvedValueOnce(list(file('a'))).mockRejectedValue(new Error('offline'))
    await show(<FilesView sid="s1" role="student" canAdd />)
    await focus()
    expect(listFiles).toHaveBeenCalledTimes(2)
    expect(text()).toContain('Hemograma.pdf')
    expect(text()).not.toContain('Could not load')
  })

  it('a background read that fails over the first load does not leave it loading', async () => {
    listFiles.mockReturnValueOnce(new Promise(() => {})).mockRejectedValue(new Error('offline'))
    await show(<FilesView sid="s1" role="student" canAdd />)
    await focus()
    expect(text()).toContain('Could not load')
    expect(button('Try again')).toBeTruthy()
  })

  it('a file that arrives after the screen is gone opens nothing', async () => {
    listFiles.mockResolvedValue(list(file('a', { type: 'jpg' })))
    let done
    fetchFile.mockReturnValue(new Promise(r => { done = r }))
    await show(<FilesView sid="s1" role="student" canAdd />)
    await click(rows()[0])
    await show(null)
    await act(async () => done(new Blob(['x'])))
    expect(openSheet).not.toHaveBeenCalled()
  })
})

describe('FileViewSheet', () => {
  it('a tap on the photo switches between fit and natural size, inside a box that does not drag the sheet', async () => {
    await show(<FileViewSheet name="Exame.jpg" blob={new Blob(['x'])} close={vi.fn()} />)
    const zoom = button('Zoom the photo in or out')
    const img = zoom.querySelector('img')
    expect(img.style.maxWidth).toBe('100%')
    expect(zoom.parentElement.hasAttribute('data-nodrag')).toBe(true)
    expect(zoom.parentElement.style.overflow).toBe('auto')
    expect(zoom.parentElement.style.touchAction).toBe('pan-x pan-y')
    await click(zoom)
    expect(img.style.maxWidth).toBe('none')
    expect(zoom.getAttribute('aria-pressed')).toBe('true')
    await click(zoom)
    expect(img.style.maxWidth).toBe('100%')
  })
})

describe('saving on the phone', () => {
  beforeEach(() => { env.mobile = true })

  it('shares the file, and a dismissed share sheet is not an error', async () => {
    shareFile.mockRejectedValueOnce(new Error('Share canceled')).mockRejectedValueOnce(new Error('No space'))
    await expect(saveFile(new Blob(['x']), 'a.pdf')).resolves.toBeUndefined()
    await expect(saveFile(new Blob(['x']), 'a.pdf')).rejects.toThrow('No space')
  })

  it('a file that cannot be saved says it could not load, from the list and from Download', async () => {
    listFiles.mockResolvedValue(list(file('a')))
    fetchFile.mockResolvedValue(new Blob(['x']))
    shareFile.mockRejectedValue(new Error('No space'))
    await show(<FilesView sid="s1" role="student" canAdd />)
    await click(rows()[0])
    expect(toast.mock.calls).toEqual([['Could not load']])
    await show(<FileViewSheet name="Foto.jpg" blob={new Blob(['x'])} close={vi.fn()} />)
    await click(button('Download'))
    expect(toast.mock.calls).toEqual([['Could not load'], ['Could not load']])
  })

  it('ignores a second Download while one is being shared', async () => {
    let done
    shareFile.mockReturnValueOnce(new Promise(r => { done = r })).mockResolvedValue()
    await show(<FileViewSheet name="Foto.jpg" blob={new Blob(['x'])} close={vi.fn()} />)
    expect(host.querySelector('img').getAttribute('alt')).toBe('Foto.jpg')
    await click(button('Download'))
    await click(button('Download'))
    expect(shareFile).toHaveBeenCalledTimes(1)
    await act(async () => done())
    await click(button('Download'))
    expect(shareFile).toHaveBeenCalledTimes(2)
  })
})

describe('FileAddSheet', () => {
  it('a send that failed goes again with the same id, and with another after the name changes', async () => {
    sendFile.mockRejectedValue(new Error('network'))
    await show(<FileAddSheet sid="s1" role="student" onSent={vi.fn()} close={vi.fn()} />)
    const input = host.querySelector('input[type=file]')
    Object.defineProperty(input, 'files', { value: [new File(['%PDF-'], 'exame.pdf')], configurable: true })
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
    await act(async () => button('Exams').click())
    await act(async () => button('Send').click())
    await act(async () => button('Send').click())
    const rename = host.querySelector('input[aria-label="File name"]')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(rename, 'Outro')
      rename.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => button('Send').click())
    const ids = sendFile.mock.calls.map(c => c[1].id)
    expect(ids[0]).toBe(ids[1])
    expect(ids[2]).not.toBe(ids[0])
    expect(sendFile.mock.calls[0][1]).toMatchObject({ name: 'exame', category: 'exam' })
  })

  it('waits for a file, a category and a name, takes slashes out of the name, and closes once sent', async () => {
    let done
    sendFile.mockReturnValue(new Promise(r => { done = r }))
    const onSent = vi.fn(), close = vi.fn()
    await show(<FileAddSheet sid="s1" role="trainer" onSent={onSent} close={close} />)
    expect(text()).toContain('Your student will see this file.')
    expect(host.querySelector('input[type=file]').getAttribute('accept')).toBe('application/pdf,image/*')
    await click(button('Send'))
    await pick()
    await click(button('Send'))
    await click(button('Exams'))
    await type('   ')
    expect(button('Send').disabled).toBe(true)   // looks it too: .btn:disabled dims
    await click(button('Send'))
    expect(sendFile).not.toHaveBeenCalled()
    await type('Exame 12/05\\2026 v1.2')
    expect(button('Send').disabled).toBe(false)
    await click(button('Send'))
    await click(button('Send'))
    expect(sendFile).toHaveBeenCalledTimes(1)
    expect(sendFile.mock.calls[0][1].name).toBe('Exame 12-05-2026 v1.2')
    await act(async () => sendFile.mock.calls[0][3].onProgress(1, 4))
    expect(host.querySelector('[role="progressbar"]').getAttribute('aria-valuenow')).toBe('25')
    await act(async () => done({}))
    expect(onSent).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('an upload that fails after its sheet is gone is still said, once', async () => {
    let lose
    sendFile.mockRejectedValueOnce(new Error('network')).mockReturnValue(new Promise((_, r) => { lose = r }))
    await show(<FileAddSheet sid="s1" role="student" onSent={vi.fn()} close={vi.fn()} />)
    await pick()
    await click(button('Exams'))
    await click(button('Send'))
    expect(host.querySelector('[role="alert"]')).toBeTruthy()
    expect(toast).not.toHaveBeenCalled()   // on screen, the sheet says it itself
    await click(button('Send'))
    await show(null)
    await act(async () => lose(Object.assign(new Error('busy'), { code: 'storage-full' })))
    expect(toast.mock.calls).toEqual([['The server is out of space.']])
  })

  it('says why a picked file cannot go', async () => {
    preparePick.mockRejectedValue(Object.assign(new Error('media-type'), { code: 'media-type' }))
    await show(<FileAddSheet sid="s1" role="student" onSent={vi.fn()} close={vi.fn()} />)
    await pick('notes.txt')
    expect(host.querySelector('[role="alert"]').textContent).toBe('Only PDF, JPG, PNG and WebP files.')
    expect(text()).toContain('Your trainer will see this file.')
  })
})

describe('the /files screen', () => {
  const Where = () => { at = useLocation().pathname; return null }
  const open = async (entries = ['/files']) => show(<MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
    <Where />
    <Routes><Route path="/files" element={<Files />} /><Route path="*" element={null} /></Routes>
  </MemoryRouter>)

  it("reads the student's own files and goes back to Settings, or to where it came from", async () => {
    useStore.setState({ user: { id: 's1', role: 'student' } })
    listFiles.mockResolvedValue(list(file('a')))
    await open()
    expect(listFiles).toHaveBeenCalledWith('s1')
    expect(button('Add file')).toBeUndefined()   // no trainer
    expect(host.querySelector('[data-back]').getAttribute('data-back')).toBe('/settings')
    await click(host.querySelector('[data-back]'))
    expect(at).toBe('/settings')
    act(() => root.unmount()); root = createRoot(host)
    useStore.setState({ user: { id: 's1', role: 'student', trainer: { name: 'Rui' } } })
    await open(['/settings/my-trainer', { pathname: '/files', state: { from: '/settings/my-trainer' } }])
    expect(button('Add file')).toBeTruthy()
    expect(host.querySelector('[data-back]').getAttribute('data-back')).toBe('/settings/my-trainer')
    await click(host.querySelector('[data-back]'))
    expect(at).toBe('/settings/my-trainer')
    useStore.setState({ user: null })
  })
})
