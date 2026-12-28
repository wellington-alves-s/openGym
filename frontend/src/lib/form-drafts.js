// What a trainer typed in a questionnaire template and has not saved, in memory only and apart per account. An entry
// exists only while there is a change. Outside the editor, so Models can drop one without loading it.
import { useStore } from '../store/useStore.js'

export const formDrafts = new Map()
export const draftKey = id => `${useStore.getState().user?.id}:${id}`

if (typeof window !== 'undefined') window.addEventListener('beforeunload', e => {
  const mine = draftKey('')
  if (![...formDrafts.keys()].some(k => k.startsWith(mine))) return
  e.preventDefault()
  e.returnValue = ''
})
