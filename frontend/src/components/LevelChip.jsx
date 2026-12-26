// A student's engagement level (lib/engagement.js) in words.
import { t } from '../lib/i18n.js'

const LEVEL = {
  lapsed: { label: () => t('Dropped off'), color: 'var(--red)' },
  risk: { label: () => t('At risk'), color: 'var(--orange)' },
  returned: { label: () => t('Back again'), color: 'var(--teal)' },
  wavering: { label: () => t('Wavering'), color: 'var(--yellow)' },
  engaged: { label: () => t('Engaged'), color: 'var(--acc)' },
  new: { label: () => t('Newcomer') },
  noplan: { label: () => t('No plan') },
}
export const levelLabel = level => LEVEL[level]?.label() || ''

export default function LevelChip({ level }) {
  const { color } = LEVEL[level] || {}
  return <span className="tag nocap">
    {color && <i aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', background: color }} />}
    {levelLabel(level)}
  </span>
}
