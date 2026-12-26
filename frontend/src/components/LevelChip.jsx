// A student's engagement level (lib/engagement.js) in words, and the tag with a dot it is drawn as.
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

export const Tag = ({ color, children }) => <span className="tag nocap">
  {color && <i aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', background: color }} />}
  {children}
</span>

export default function LevelChip({ level }) {
  return <Tag color={LEVEL[level]?.color}>{levelLabel(level)}</Tag>
}
