import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api, apiBlob, apiUpload } from './api.js'
import { fetchFile, listFiles, removeFile, sendFile } from './files-api.js'

vi.mock('./api.js', () => ({ api: vi.fn(), apiUpload: vi.fn(), apiBlob: vi.fn() }))

beforeEach(() => vi.resetAllMocks())

describe('files-api', () => {
  it('lists the files of a student', async () => {
    api.mockResolvedValue({ files: [] })
    expect(await listFiles('s1')).toEqual({ files: [] })
    expect(api).toHaveBeenCalledWith('/api/media/files/s1')
  })
  it('announces a file and only then sends its bytes', async () => {
    const blob = new Blob(['x']), order = []
    api.mockImplementation(async () => { await null; order.push('announced'); return { file: {} } })
    apiUpload.mockImplementation(async () => { order.push('sent'); return { file: { id: 'i1' } } })
    expect(await sendFile('s1', { id: 'i1', name: 'N', category: 'exam' }, { blob, mime: 'application/pdf' })).toEqual({ file: { id: 'i1' } })
    expect(api).toHaveBeenCalledWith('/api/media/files/s1', { method: 'POST', body: JSON.stringify({ id: 'i1', name: 'N', category: 'exam' }) })
    expect(apiUpload).toHaveBeenCalledWith('/api/media/files/s1/i1', blob, 'application/pdf', { onProgress: undefined })
    expect(order).toEqual(['announced', 'sent'])
  })
  it('a refused announcement sends nothing', async () => {
    api.mockRejectedValue(new Error('no'))
    await expect(sendFile('s1', { id: 'i1', name: 'N', category: 'exam' }, { blob: new Blob(), mime: 'application/pdf' })).rejects.toThrow('no')
    expect(apiUpload).not.toHaveBeenCalled()
  })
  it('fetches a file as a Blob of its type', async () => {
    apiBlob.mockResolvedValue(new Blob(['abc']))
    const got = await fetchFile('s1', { id: 'i1', type: 'png', size: 3 })
    expect(apiBlob).toHaveBeenCalledWith('/api/media/files/s1/i1', { expectSize: 3 })
    expect(got.type).toBe('image/png')
    expect(got.size).toBe(3)
  })
  it('deletes a file', async () => {
    await removeFile('s1', 'i1')
    expect(api).toHaveBeenCalledWith('/api/media/files/s1/i1', { method: 'DELETE' })
  })
})
