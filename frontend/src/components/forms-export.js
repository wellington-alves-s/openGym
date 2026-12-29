// The student's questionnaires as a CSV file, from the Assessments screen and from the delete-account sheet.
import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { formsCsv } from '../lib/forms.js'
import { exportMyForms, myForms } from '../lib/forms-api.js'
import { todayISO } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { saveFile } from './FileViewSheet.jsx'

export async function exportForms() {
  const account = () => useStore.getState().user?.id
  const uid = account()
  try {
    const records = await exportMyForms()
    if (account() !== uid) return   // health data: never saved under another account
    const csv = formsCsv(records, [t('Questionnaire'), t('Asked on'), t('Sent on'), t('Question'), t('Answer')])
    // the BOM is for Excel, which would otherwise garble the accents
    await saveFile(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), `opengym-assessments-${todayISO()}.csv`)
  } catch {
    useUI.getState().toast(t('Could not export your answers. Check your connection and try again.'))
  }
}

/** For the delete-account sheet: the export once the server says there is a record, `formsUnread` when the network or
 *  the server failed to say; no `uid`, neither. */
export function useFormsExport(uid) {
  const [read, setRead] = useState(null)   // { uid, has }
  useEffect(() => {
    if (uid) myForms().then(
      forms => setRead({ uid, has: forms.length > 0 }),
      e => { if (!e?.status || e.status >= 500) setRead({ uid }) }
    )
  }, [uid])
  const mine = uid && read?.uid === uid ? read : null
  return { exportForms: mine?.has ? exportForms : undefined, formsUnread: !!mine && mine.has === undefined }
}
