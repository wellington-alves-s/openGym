// The address links to this server are built on. A paired phone's own origin is the app's internal
// one, so there it is the server it is paired with.
import { remoteAuth } from './api.js'

export function shareBase(loc = window.location) {
  const base = remoteAuth()?.base
  return base ? base.replace(/\/+$/, '') + '/' : loc.origin + loc.pathname
}
