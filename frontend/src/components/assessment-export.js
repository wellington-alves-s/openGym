// The student's physical assessments as a CSV file, from the Assessments screen and from the delete-account sheet.
import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { readAssessmentCache } from '../lib/assessment-cache.js'
import { assessmentsCsv } from '../lib/assessments.js'
import { partRows } from '../lib/assessment-tests.js'
import { myAssessments } from '../lib/assessments-api.js'
import { todayISO } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { saveFile } from './FileViewSheet.jsx'

export async function exportAssessments() {
  const uid = useStore.getState().user?.id
  try {
    // With no answer the device copy is saved; with no copy either, an empty file would look like a backup.
    const records = await myAssessments().catch(e => {
      const kept = readAssessmentCache(uid)
      if (!kept.length) throw e
      return kept
    })
    // Health data: never saved under another account, of this tab or another of this browser.
    if (useStore.getState().user?.id !== uid || (localStorage.getItem('gym_owner') ?? uid) !== uid) return
    const csv = assessmentsCsv(records, [t('Date'), t('Field'), t('Value'), t('Unit')], partRows)
    // the BOM is for Excel, which would otherwise garble the accents
    await saveFile(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), `opengym-physical-assessments-${todayISO()}.csv`)
  } catch {
    useUI.getState().toast(t('Could not export your assessments. Check your connection and try again.'))
  }
}

/** For the delete-account sheet: the export once there is a record, on the server or, when it cannot be asked, on
 *  the device. When neither could say, `assessmentsUnread` and the export too, which asks again; no `uid`, neither. */
export function useAssessmentsExport(uid) {
  const [read, setRead] = useState(null)   // { uid, has }
  useEffect(() => {
    if (uid) myAssessments().then(
      list => setRead({ uid, has: list.length > 0 }),
      e => {
        if (readAssessmentCache(uid).length) setRead({ uid, has: true })
        else if (!e?.status || e.status >= 500) setRead({ uid })
      }
    )
  }, [uid])
  const mine = uid && read?.uid === uid ? read : null
  return { exportAssessments: mine && mine.has !== false ? exportAssessments : undefined, assessmentsUnread: !!mine && mine.has === undefined }
}
