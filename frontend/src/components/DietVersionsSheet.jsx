// The published versions of a student's meal plan: VersionsSheet, with the restore going through the
// draft session, which takes the restored plan and revision.
import { studentDietDrafts } from '../lib/diet-draft.js'
import { restoreDiet } from '../lib/trainer-api.js'
import { dietErrorText } from './DietPublishSheet.jsx'
import VersionsSheet from './VersionsSheet.jsx'

export default function DietVersionsSheet({ sid, ...props }) {
  const send = v => studentDietDrafts.run(sid, rev => restoreDiet(sid, v, rev).then(r => ({ rev: r.diet._rev, plan: r.diet.draft.plan })))
  return <VersionsSheet {...props} send={send} errorText={dietErrorText} />
}
