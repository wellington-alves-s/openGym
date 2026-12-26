import { describe, expect, it } from 'vitest'
import { centsText, fmtBRL, parseBRL } from './money.js'

describe('fmtBRL', () => {
  it('writes centavos as reais in the language’s locale (English here)', () => {
    expect(fmtBRL(123456)).toBe('R$1,234.56')
    expect(fmtBRL(5)).toBe('R$0.05')
  })
})

describe('parseBRL', () => {
  it('reads an amount typed the Brazilian or the plain way, as centavos', () => {
    expect(['1.234,56', '100', '100,5', '1234.56', ' 99,90 '].map(parseBRL)).toEqual([123456, 10000, 10050, 123456, 9990])
    expect(parseBRL('999.999,99')).toBe(99999999)
  })

  it('refuses everything else', () => {
    for (const bad of ['', '0', '0,00', '12,345', '-5', 'abc', '1,2,3', '1000000', '1e3']) expect(parseBRL(bad), bad).toBeNull()
  })
})

describe('centsText', () => {
  it('writes what parseBRL reads back', () => {
    expect(centsText(123456)).toBe('1234,56')
    for (const cents of [1, 5, 10000, 123456, 99999999]) expect(parseBRL(centsText(cents))).toBe(cents)
  })
})
