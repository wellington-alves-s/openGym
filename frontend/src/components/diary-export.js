// The food diary as a CSV file, from the diary screen and from the delete-account sheet.
import { useEffect, useSyncExternalStore } from 'react'
import { useUI } from '../store/useUI.js'
import { diaryCsv } from '../lib/diary.js'
import { collectDiary, diarySession } from '../lib/diary-session.js'
import { todayISO } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { saveFile } from './FileViewSheet.jsx'

export async function exportDiary(uid) {
  try {
    const csv = diaryCsv(await collectDiary(uid), {
      headers: [t('Date'), t('Meal'), t('Status'), t('Food'), t('Amount'), t('Unit'), 'kcal',
        t('Protein (g)'), t('Carbohydrate (g)'), t('Fat (g)'), t('Fibre (g)'), t('Note')],
      asPlanned: t('as planned'), changed: t('with changes'), extra: t('extra'), skipped: t('Skipped'),
      water: t('Water'), goal: t("Student's goal"),
    })
    // the BOM is for Excel, which would otherwise garble the accents
    await saveFile(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), `opengym-diary-${todayISO()}.csv`)
  } catch {
    useUI.getState().toast(t('Could not export the diary. Check your connection and try again.'))
  }
}

const never = () => () => {}

/** The export, once there is a diary (months on the server or unsent entries); no `uid`, none. */
export function useDiaryExport(uid) {
  const session = uid ? diarySession(uid) : null
  // The read at the start may have failed. Not on `session`: the new one after a wipe must read nothing.
  useEffect(() => { if (uid) diarySession(uid).load().catch(() => {}) }, [uid])
  const any = useSyncExternalStore(session?.subscribe ?? never, () => !!session?.getState().index.length)
  return any ? () => exportDiary(uid) : undefined
}
