// What a trainer typed in a questionnaire template and has not saved, in memory only and apart per account. An entry
// exists only while there is a change. Outside the editor, so Models can drop one without loading it.
import { useStore } from '../store/useStore.js'

export const formDrafts = new Map()
export const draftKey = id => `${useStore.getState().user?.id}:${id}`

// The save under way for each draft, here and not in the editor: one left and opened again finds it, waits for it and
// sends no second one.
export const formSaves = new Map()
export function startSave(key, send) {
  const before = formDrafts.get(key)
  const save = send().then(({ model }) => {
    // What was typed while it was out stays, under the new revision. A discard meanwhile stays a discard.
    const now = formDrafts.get(key)
    formDrafts.delete(key)
    const typed = now && now !== before ? { ...now, _rev: model._rev } : null
    if (typed) formDrafts.set(key.slice(0, key.indexOf(':') + 1) + model.id, typed)   // the account that saved
    return { model, typed }
  }).finally(() => formSaves.delete(key))
  formSaves.set(key, save)
  return save
}

if (typeof window !== 'undefined') window.addEventListener('beforeunload', e => {
  const mine = draftKey('')
  if (![...formDrafts.keys()].some(k => k.startsWith(mine))) return
  e.preventDefault()
  e.returnValue = ''
})
