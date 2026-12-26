// The static Pix code (BR Code, Banco Central): every field is a two-digit id, a two-digit length and the value.

// CRC16, polynomial 0x1021, starting at 0xFFFF, as four hex digits.
export function crc16(text) {
  let crc = 0xFFFF
  for (let i = 0; i < text.length; i++) {
    crc ^= text.charCodeAt(i) << 8
    for (let bit = 0; bit < 8; bit++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xFFFF
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}

const field = (id, value) => id + String(value.length).padStart(2, '0') + value
// Printable ASCII only; the accents NFD splits off go with the rest.
const plain = (text, max) => text.normalize('NFD').replace(/[^ -~]/g, '').trim().slice(0, max)

// `key` as the server stores it, `amount` in centavos, `txid` letters and digits.
export function pixCode({ key, name, city, amount, txid }) {
  const body = field('00', '01')
    + field('26', field('00', 'br.gov.bcb.pix') + field('01', key))
    + field('52', '0000') + field('53', '986')
    + (amount ? field('54', Math.floor(amount / 100) + '.' + String(amount % 100).padStart(2, '0')) : '')
    + field('58', 'BR') + field('59', plain(name, 25)) + field('60', plain(city, 15))
    + field('62', field('05', txid || '***'))
    + '6304'
  return body + crc16(body)
}
