import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearSharedFiles, shareFile } from './mobile.js'

const h = vi.hoisted(() => ({ calls: [], rmdirError: null }))
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: {
    rmdir: async o => { h.calls.push(['rmdir', o]); if (h.rmdirError) throw h.rmdirError },
    mkdir: async o => { h.calls.push(['mkdir', o]) },
    writeFile: async o => { h.calls.push(['write', o]) },
    appendFile: async o => { h.calls.push(['append', o]) },
    getUri: async o => ({ uri: 'file:///cache/' + o.path }),
  },
}))
vi.mock('@capacitor/share', () => ({ Share: { share: async o => { h.calls.push(['share', o]) } } }))

beforeEach(() => { h.calls = []; h.rmdirError = null })

const folder = { path: 'shared-files', directory: 'CACHE', recursive: true }

describe('sharing a file from the phone', () => {
  it('empties the folder, writes the file there and shares it under its name; no folder yet is fine', async () => {
    h.rmdirError = new Error('Folder does not exist')
    await shareFile(new Blob(['abc']), 'a.pdf')
    expect(h.calls).toEqual([
      ['rmdir', folder],
      ['mkdir', folder],
      ['write', { path: 'shared-files/a.pdf', directory: 'CACHE', data: 'YWJj' }],
      ['share', { title: 'a.pdf', url: 'file:///cache/shared-files/a.pdf' }],
    ])
  })
  it('clearSharedFiles removes the folder and never rejects', async () => {
    await clearSharedFiles()
    expect(h.calls).toEqual([['rmdir', folder]])
    h.rmdirError = new Error('Folder does not exist')
    await expect(clearSharedFiles()).resolves.toBeUndefined()
  })
})
