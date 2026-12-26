// The invite a trainer gives a student is origin + ?join=CODE, the twin of lib/device-link.js's
// ?link=. A payment link is the same with ?pay=. HashRouter never sees that query, so we read
// window.location.search directly.
import { shareBase } from './share-base.js'

const param = (search, name) => new URLSearchParams(search.startsWith('?') ? search.slice(1) : search).get(name) || ''
export const joinTokenFromSearch = search => param(search, 'join')
export const payTokenFromSearch = search => param(search, 'pay')

export function stripJoinFromUrl() {
  if (typeof window === 'undefined') return
  const u = new URL(window.location.href)
  if (!u.searchParams.has('join')) return
  u.searchParams.delete('join')
  const q = u.searchParams.toString()
  history.replaceState({}, '', u.pathname + (q ? '?' + q : '') + u.hash)
}

// On the server's address (share-base.js), a subpath deployment included (the server knows its
// ORIGIN, not the path).
export function joinLinkUrl(code, loc = window.location) {
  return shareBase(loc) + '?join=' + encodeURIComponent(code)
}

export function payLinkUrl(code, loc = window.location) {
  return shareBase(loc) + '?pay=' + encodeURIComponent(code)
}
