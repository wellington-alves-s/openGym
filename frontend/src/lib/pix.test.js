import { describe, expect, it } from 'vitest'
import { crc16, pixCode } from './pix.js'

describe('crc16', () => {
  it('is CRC16/CCITT-FALSE, four uppercase digits', () => {
    expect(crc16('123456789')).toBe('29B1')
  })
})

describe('pixCode', () => {
  it('builds the Banco Central manual’s example', () => {
    expect(pixCode({ key: '123e4567-e12b-12d1-a456-426655440000', name: 'Fulano de Tal', city: 'BRASILIA' }))
      .toBe('00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D')
  })

  it('carries the amount and the txid, and cuts name and city to plain ASCII', () => {
    const code = pixCode({ key: '12345678900', name: 'João Gonçalves da Silva Sauro Filho', city: 'São José dos Campos', amount: 10005, txid: 'AbC123' })
    expect(code).toContain('53039865406100.055802BR')   // field 54 sits between 53 and 58
    expect(code).toContain('5925Joao Goncalves da Silva S')
    expect(code).toContain('6015Sao Jose dos Ca')
    expect(code).toContain('62100506AbC123')
    expect(code.slice(-4)).toBe(crc16(code.slice(0, -4)))
  })

  it('drops what is not printable ASCII and writes small amounts with two decimals', () => {
    const code = pixCode({ key: 'a@b.co', name: 'Ana 💪', city: 'Rio', amount: 5 })
    expect(code).toContain('54040.05')
    expect(code).toContain('5903Ana6003Rio')
  })
})
