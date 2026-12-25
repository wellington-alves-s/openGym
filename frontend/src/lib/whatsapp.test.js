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

  it('gives nothing for a number that would open a wrong or dead chat: no area code, a date, a leading 0', () => {
    for (const v of ['91234-5678', '3456-7890', '12/05/1990', '011 91234-5678', '(011) 1234-5678', '01112345678', '0055 11 91234-5678']) {
      expect(whatsappLink(v), v).toBeNull()
    }
  })

  it('gives nothing for what is not a number', () => {
    for (const v of ['', '123', 'abc11912345678', '1234567890123456', undefined, null]) expect(whatsappLink(v)).toBeNull()
  })
})
