// Money is an integer number of centavos; this is where it is written and read.
import { dateLocale } from './i18n-core.js'

export const fmtBRL = cents => new Intl.NumberFormat(dateLocale(), { style: 'currency', currency: 'BRL' }).format(cents / 100)

// What an amount field starts with: parseBRL reads it back.
export const centsText = cents => (cents / 100).toFixed(2).replace('.', ',')

// "1.234,56", "100", "100,5" or "1234.56" as centavos; null for anything else or outside 1 to 99999999.
export function parseBRL(text) {
  const m = /^(?:(\d+|\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?|(\d+)\.(\d{1,2}))$/.exec(String(text).trim())
  if (!m) return null
  const cents = Number((m[1] ?? m[3]).replace(/\./g, '')) * 100 + Number((m[2] ?? m[4] ?? '').padEnd(2, '0'))
  return cents >= 1 && cents <= 99999999 ? cents : null
}
