import { describe, expect, it } from 'vitest'
import { whatsappLink } from './whatsapp.js'

describe('whatsappLink', () => {
  it('keeps the digits, with 55 in front of a Brazilian number written without a country code', () => {
    expect(whatsappLink('+55 (11) 91234-5678')).toBe('https://wa.me/5511912345678')
    expect(whatsappLink('11912345678')).toBe('https://wa.me/5511912345678')
    expect(whatsappLink('(11) 1234-5678')).toBe('https://wa.me/551112345678')
    expect(whatsappLink('+1 415 555 2671')).toBe('https://wa.me/14155552671')
    expect(whatsappLink('(+1) 415 555 2671')).toBe('https://wa.me/14155552671')
  })

  it('gives nothing for what is not a number', () => {
    for (const v of ['', '123', 'abc11912345678', '1234567890123456', undefined, null]) expect(whatsappLink(v)).toBeNull()
  })
})
