// The student's own foods and measures, in the shape the food sheets read (useFoodBank in
// DietItemSheet.jsx), kept and sent with the food diary. `useDiaryBank(uid)` has no hooks of its own,
// so it can be called where a sheet is opened; what it answers is the hook the sheet calls.
// Until the server's bank was read `doc` is null: a measure written on top of nothing would replace
// the food's whole list. Foods known by then (`known`) are still listed, and new ones can be made.
import { useEffect } from 'react'
import { useCloseOnAccountChange } from './DietItemSheet.jsx'
import { bankChanges, bankDoc } from '../lib/diary-queue.js'
import { diarySession, useDiary } from '../lib/diary-session.js'
import { useStore } from '../store/useStore.js'

export const DIARY_FOODS = 200   // DIARY_LIMITS.foods in api/diary.js

export default function useDiaryBank(uid) {
  return function useBank(close) {
    const { foods, foodsRead, foodsFailed } = useDiary(uid)
    useCloseOnAccountChange(close)
    const session = diarySession(uid)
    useEffect(() => { session.readFoods() }, [session])

    // What `fn` changes in the bank as it is now.
    const plan = fn => {
      if (useStore.getState().user?.id !== uid) throw new Error('account changed')
      const doc = session.getState().foods
      const before = bankDoc(doc), after = fn(before)
      // Two devices may join above the limit: only adding is refused, not editing or deleting.
      if (after.foods.length > DIARY_FOODS && after.foods.length > before.foods.length) {
        throw Object.assign(new Error('too many foods'), { data: { code: 'too-many-diary-foods' } })
      }
      return bankChanges(before, after, doc, Date.now())
    }
    const measured = changes => changes.some(c => c.kind === 'measures')

    const save = async fn => {
      await session.restore()   // before it, the foods would read as none
      let changes = plan(fn)
      // a food alone never waits for the server
      if (measured(changes) && !session.getState().foodsRead) {
        if (!(await session.readFoods())) throw new Error('food bank not read')
        changes = plan(fn)
      }
      await session.write(changes)
      return bankDoc(session.getState().foods)
    }

    const known = bankDoc(foods)
    // Nothing to adopt: the diary is subscribed to.
    return { doc: foodsRead ? known : null, known: known.foods, adopt: () => {}, failed: !foodsRead && foodsFailed, load: session.readFoods, change: save, save }
  }
}
