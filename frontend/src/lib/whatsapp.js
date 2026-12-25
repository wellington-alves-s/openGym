// The https://wa.me link for a number as someone typed it, or null when it is not one. Without a
// `+`, 10 or 11 digits is a Brazilian number written without its country code. Fewer than that has
// no area code, and a leading 0 is a dialling prefix: either would open a wrong or dead chat.
export function whatsappLink(phone) {
  const s = String(phone ?? '').trim()
  if (/\p{L}/u.test(s)) return null
  let digits = s.replace(/\D/g, '')
  const plus = s.includes('+')
  if (digits.startsWith('0') || (!plus && digits.length < 10)) return null
  if (!plus && digits.length <= 11) digits = '55' + digits
  return digits.length >= 8 && digits.length <= 15 ? `https://wa.me/${digits}` : null
}
