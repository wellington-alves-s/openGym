// Publishing a student's draft meal plan as the next numbered version: PublishSheet over the diet
// routes, through the draft session so the revision stays the session's.
import { studentDietDrafts } from '../lib/diet-draft.js'
import { t } from '../lib/i18n.js'
import { publishDiet } from '../lib/trainer-api.js'
import PublishSheet, { rxErrorText } from './PublishSheet.jsx'

export const dietErrorText = e => e?.status === 409 ? t('The meal plan changed somewhere else')
  : e?.data?.code === 'empty-draft' ? t('Add at least one item or goal first') : rxErrorText(e)

// `onPublished(diet)`: the document the publish answered with, so the screen needs no second read.
export default function DietPublishSheet({ sid, onPublished, ...props }) {
  const send = note => studentDietDrafts.run(sid, rev => publishDiet(sid, note, rev).then(r => { onPublished(r.diet); return { rev: r.diet._rev, v: r.v } }))
  return <PublishSheet {...props} send={send} errorText={dietErrorText} emptyText={t('Add at least one item or goal first')}
    intro={t('Your student gets this meal plan the next time they open the app.')} />
}
