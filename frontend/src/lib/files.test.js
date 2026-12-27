import { describe, expect, it, vi } from 'vitest'
import { categoryLabel, fileError, fileNameOf, groupFiles, mimeOf, nameFromPick, preparePick, sizeText } from './files.js'

const bytes = (list, type = '') => new Blob([new Uint8Array(list)], { type })
const ascii = s => [...s].map(c => c.charCodeAt(0))
const deps = () => ({
  decodeImage: vi.fn(async () => ({ width: 4032, height: 3024, close: vi.fn() })),
  encodeImage: vi.fn(async () => ({ blob: new Blob(['x']), mime: 'image/jpeg' })),
})

describe('files', () => {
  it('a file name is safe on a phone and ends in the detected type', () => {
    expect(fileNameOf({ name: 'a/b\\c:d#e%', type: 'pdf' })).toBe('a b c d e.pdf')
    expect(fileNameOf({ name: '..', type: 'jpg' })).toBe('file.jpg')
    expect(fileNameOf({ name: 'Exame.png', type: 'webp' })).toBe('Exame.png.webp')
    expect([...fileNameOf({ name: '💪'.repeat(120), type: 'pdf' })]).toHaveLength(64)
  })
  it('the name field starts as the picked name without its extension', () => {
    expect(nameFromPick('Hemograma 2026.PDF')).toBe('Hemograma 2026')
    expect(nameFromPick('.pdf')).toBe('')
    expect([...nameFromPick('x'.repeat(200) + '.jpg')]).toHaveLength(120)
    expect(nameFromPick('Dr. Silva exame')).toBe('Dr. Silva exame')
  })
  it('the name field never holds a character the server refuses', () => {
    expect(nameFromPick('a\u0000b\u007f/c\\d\u202Ee\u2066f\uD800g💪.pdf')).toBe('abcdefg💪')
  })
  it('groups in category order, newest first, without empty groups', () => {
    const f = (id, category, at) => ({ id, category, at })
    expect(groupFiles([f('a', 'other', 1), f('b', 'diet', 1), f('c', 'diet', 2)]).map(g => [g.category, g.files.map(x => x.id)]))
      .toEqual([['diet', ['c', 'b']], ['other', ['a']]])
  })
  it('names a category, a type and a size', () => {
    expect(['diet', 'exam', 'planner', 'other'].map(categoryLabel)).toEqual(['Meal plan', 'Exams', 'Planners', 'Other files'])
    expect(['pdf', 'jpg', 'png', 'webp'].map(mimeOf)).toEqual(['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
    expect([sizeText(10), sizeText(2048), sizeText(1.5 * 1048576)]).toEqual(['1 KB', '2 KB', '1.5 MB'])
  })
  it('a HEIC the device can read goes up as JPEG, at most 2400 px', async () => {
    const d = deps()
    const heic = bytes([0, 0, 0, 24, ...ascii('ftypheic'), 0, 0, 0, 0])
    expect(await preparePick(heic, d)).toMatchObject({ mime: 'image/jpeg' })
    expect(d.encodeImage.mock.calls[0].slice(1, 3)).toEqual([2400, 0.85])
  })
  it('a PDF goes as it is; too big or another type is refused', async () => {
    const d = deps()
    const pdf = bytes(ascii('%PDF-1.4'))
    expect(await preparePick(pdf, d)).toEqual({ blob: pdf, mime: 'application/pdf' })
    expect(d.encodeImage).not.toHaveBeenCalled()
    await expect(preparePick(new Blob(['%PDF-', new Uint8Array(10 * 1048576)]), d)).rejects.toMatchObject({ code: 'media-too-large' })
    await expect(preparePick(bytes(ascii('GIF89a')), d)).rejects.toMatchObject({ code: 'media-type' })
  })
  it('a photo still over 10 MB steps down, then is refused; the picture is closed either way', async () => {
    const d = deps(), pic = { width: 100, height: 100, close: vi.fn() }
    d.decodeImage = vi.fn(async () => pic)
    d.encodeImage = vi.fn(async () => ({ blob: { size: 10 * 1048576 + 1 }, mime: 'image/jpeg' }))
    await expect(preparePick(bytes([0xff, 0xd8, 0xff]), d)).rejects.toMatchObject({ code: 'media-too-large' })
    expect(d.encodeImage.mock.calls.map(c => c.slice(1, 3))).toEqual([[2400, 0.85], [2400, 0.7], [1600, 0.7]])
    expect(pic.close).toHaveBeenCalledOnce()
  })
  it('refuses a photo too large to open, before or after the decode', async () => {
    const d = deps()
    const png = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...ascii('IHDR'), 0, 0, 0x4e, 0x20, 0, 0, 0x4e, 0x20])
    await expect(preparePick(png, d)).rejects.toMatchObject({ code: 'photo-too-big' })
    await expect(preparePick(new Blob([new Uint8Array([0xff, 0xd8, 0xff]), new Uint8Array(40 * 1048576)]), d)).rejects.toMatchObject({ code: 'photo-too-big' })
    expect(d.decodeImage).not.toHaveBeenCalled()
    d.decodeImage = vi.fn(async () => ({ width: 8000, height: 8000, close: vi.fn() }))
    await expect(preparePick(bytes([0xff, 0xd8, 0xff]), d)).rejects.toMatchObject({ code: 'photo-too-big' })
  })
  it('a file the device cannot hand over is unreadable', async () => {
    const gone = { size: 1, slice: () => ({ arrayBuffer: async () => { throw new DOMException('gone', 'NotReadableError') } }) }
    await expect(preparePick(gone, deps())).rejects.toMatchObject({ code: 'unreadable' })
  })
  it('says why, from an upload error (code) and from an api() error (data.code)', () => {
    expect(fileError({ status: 413, code: 'files-quota' })).toBe('No space left: 200 MB per student.')
    expect(fileError({ status: 400, data: { code: 'too-many-files' } })).toBe('Up to 300 files per student.')
    expect(fileError({ status: 400, data: { code: 'not-linked' } })).toBe('You are not linked to a trainer.')
    expect(fileError({ code: 'busy' })).toBe(fileError({ code: 'locked' }))
    expect(fileError({ status: 404, data: {} })).toBe('Could not save. Try again.')
  })
})
