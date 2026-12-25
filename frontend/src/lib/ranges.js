import { t } from './i18n-core.js'

// The date range buttons under the weight chart (views/Body.jsx), and since issue #511 on the
// exercise sheet's Statistics tab too.
// In days, 0 = everything; a function because the labels follow the current language.
export const rangeOptions = () => [{ value: 30, label: '1M' }, { value: 90, label: '3M' }, { value: 365, label: '1Y' }, { value: 0, label: t('All') }]
// Where a range starts, in ms. Worked out once per pick rather than from each render's clock, so
// the memoised chart arrays keep their identity (LineChart drops its hover on a new one).
export const rangeStart = days => (days ? Date.now() - days * 86400000 : 0)
