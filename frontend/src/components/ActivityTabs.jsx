import { useLocation, useNavigate } from 'react-router-dom'
import { t } from '../lib/i18n.js'
import { Segmented } from './ui.jsx'

// The strip that links Activities, History and Body. They are peers, so a switch replaces the entry.
export default function ActivityTabs() {
  const nav = useNavigate()
  const { pathname } = useLocation()
  return <Segmented className="seg-range" value={pathname}
    // A tap on the open tab stays put: going to the bare path would drop /body?tab=advanced.
    onChange={path => { if (path !== pathname) nav(path, { replace: true }) }}
    options={[{ value: '/stats', label: t('Activities') }, { value: '/history', label: t('History') }, { value: '/body', label: t('Body') }]} />
}
