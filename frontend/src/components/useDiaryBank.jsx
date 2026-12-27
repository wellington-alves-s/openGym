// The student's own foods and measures, in the shape the food sheets read (useFoodBank in
// DietItemSheet.jsx), kept and sent with the food diary. `useDiaryBank(uid)` has no hooks of its own,
// so it can be called where a sheet is opened; what it answers is the hook the sheet calls.
import { useCloseOnAccountChange } from './DietItemSheet.jsx'
import { bankChanges, bankDoc } from '../lib/diary-queue.js'
import { diarySession, useDiary } from '../lib/diary-session.js'
import { useStore } from '../store/useStore.js'

const LIMIT = 200   // DIARY_LIMITS.foods in api/diary.js

export default function useDiaryBank(uid) {
  return function useBank(close) {
    const { ready, foods } = useDiary(uid)
    useCloseOnAccountChange(close)
    const session = diarySession(uid)

    const save = async fn => {
      await session.restore()   // before it, the foods would read as none
      if (useStore.getState().user?.id !== uid) throw new Error('account changed')
      const doc = session.getState().foods
      const before = bankDoc(doc), after = fn(before)
      // Two devices may join above the limit: only adding is refused, not editing or deleting.
      if (after.foods.length > LIMIT && after.foods.length > before.foods.length) {
        throw Object.assign(new Error('too many foods'), { data: { code: 'too-many-diary-foods' } })
      }
      await session.write(bankChanges(before, after, doc, Date.now()))
      return bankDoc(session.getState().foods)
    }

    // Nothing to adopt: the diary is subscribed to. Being offline is no failure, the device has a copy.
    return { doc: ready ? bankDoc(foods) : null, adopt: () => {}, failed: false, load: session.load, change: save, save }
  }
}
