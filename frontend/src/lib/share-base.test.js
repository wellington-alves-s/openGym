// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { setRemoteAuth } from './api.js'
import { shareBase } from './share-base.js'
import { joinLinkUrl, payLinkUrl } from './student-link.js'

const app = { origin: 'https://localhost', pathname: '/' }

describe('shareBase', () => {
  afterEach(() => setRemoteAuth('', null))

  it('is this app’s own address, subpath included', () => {
    expect(shareBase({ origin: 'https://example.com', pathname: '/gym/' })).toBe('https://example.com/gym/')
  })

  it('is the paired server’s address on a paired phone, with one trailing slash', () => {
    for (const base of ['https://gym.example', 'https://gym.example/']) {
      setRemoteAuth(base, 'tok')
      expect(shareBase(app)).toBe('https://gym.example/')
    }
    expect(joinLinkUrl('AB-12', app)).toBe('https://gym.example/?join=AB-12')
    expect(payLinkUrl('c0de', app)).toBe('https://gym.example/?pay=c0de')
  })
})
