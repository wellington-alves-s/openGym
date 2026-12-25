// The https://wa.me link for a number as someone typed it, or null when it is not one. Without a
// `+`, 10 or 11 digits is a Brazilian number written without its country code.
export function whatsappLink(phone) {
  const s = String(phone ?? '').trim()
  if (/\p{L}/u.test(s)) return null
  let digits = s.replace(/\D/g, '')
  if (!s.startsWith('+') && (digits.length === 10 || digits.length === 11)) digits = '55' + digits
  return digits.length >= 8 && digits.length <= 15 ? `https://wa.me/${digits}` : null
}
