// On a student's page (lib/student-view.js): data the server held back, which is not the same as
// data the student never recorded.
import { t } from '../lib/i18n.js'

export default function NotShared() {
  return <div className="muted small">{t('The student does not share this.')}</div>
}
