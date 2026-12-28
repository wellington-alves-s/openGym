// A diet plan, read only: the student's screen, and the trainer's preview (no publishedAt there).
import { useState } from 'react'
import { describeAmount, hasGoal, mealTotals, menuTotals } from '../lib/diet.js'
import { dayLine, goalLine, goalOnly } from '../lib/diet-print.js'
import { fmtDate, isoOf, todayISO } from '../lib/format.js'
import { dateLocale, t } from '../lib/i18n.js'

// The menu picked, kept for the session. A plan without it shows its first.
let picked = null

const wrap = { minWidth: 0, overflowWrap: 'anywhere' }
const day = iso => fmtDate(iso, false, true)
const Partial = ({ totals }) => totals.partial ? <div className="small dim">{t('Does not include items without values.')}</div> : null

export function Item({ item, sub }) {
  const name = item.food === undefined ? item.text : item.name
  const amount = describeAmount(item)   // none for a free text, which then has the row to itself
  return <div className={'row between' + (sub ? ' small dim' : '')} style={{ alignItems: 'flex-start', paddingInlineStart: sub ? 14 : 0, marginTop: sub ? 2 : 8 }}>
    <span style={wrap}>{sub ? t('or {0}', name) : name}</span>
    {amount && <span className="small dim" style={{ ...wrap, textAlign: 'end', flex: '0 1 45%' }}>{amount}</span>}
  </div>
}

const whole = n => Math.round(n).toLocaleString(dateLocale())

// What a diary day adds up to, each value against the prescribed one when there is one. `bare` inside a card.
export function Totals({ view, bare }) {
  const { eaten, prescribed, menu } = view
  const of = k => (prescribed[k] !== undefined ? `${whole(eaten[k])}/${whole(prescribed[k])}` : whole(eaten[k]))
  return <div className={bare ? undefined : 'card'} style={bare ? { marginTop: 6 } : undefined}>
    <strong>{prescribed.kcal !== undefined ? t('{0} of {1} kcal', whole(eaten.kcal), whole(prescribed.kcal)) : `${whole(eaten.kcal)} kcal`}</strong>
    <div className="small dim">{[t('Protein {0} g', of('p')), t('Carbohydrate {0} g', of('c')), t('Fat {0} g', of('f')), t('Fibre {0} g', of('fib'))].join(' · ')}</div>
    <Partial totals={{ partial: eaten.partial || (menu && menuTotals(menu).partial) }} />
  </div>
}

export default function DietView({ plan, publishedAt }) {
  const [id, setId] = useState(picked)
  const menu = plan.menus.find(m => m.id === id) || plan.menus[0]
  const pick = next => { picked = next; setId(next) }
  const expired = !!plan.until && plan.until < todayISO()
  const facts = [
    Number.isFinite(publishedAt) && t('Published {0}', day(isoOf(new Date(publishedAt)))),
    plan.until && !expired && t('Valid until {0}', day(plan.until)),
  ].filter(Boolean)
  const total = menuTotals(menu)
  const noSum = goalOnly(menu)

  return <>
    {facts.length > 0 && <div className="small dim" style={{ marginBottom: 10 }}>{facts.join(' · ')}</div>}
    {expired && <div className="card small" role="status" style={{ color: 'var(--orange)' }}>{t('This plan expired on {0}.', day(plan.until))}</div>}
    {plan.note && <div className="card small" style={{ ...wrap, whiteSpace: 'pre-wrap' }}>{plan.note}</div>}
    <div className="chips" style={{ marginBottom: 8 }}>
      {plan.menus.map(m => <button key={m.id} className={'chip nocap' + (m === menu ? ' on' : '')} aria-pressed={m === menu} onClick={() => pick(m.id)}>{m.name}</button>)}
    </div>
    <div className="card">
      {hasGoal(menu) && <div><strong>{t('Goal: {0}', goalLine(menu.goal))}</strong></div>}
      {!noSum && (hasGoal(menu) ? <div className="small dim">{t('Plan: {0}', dayLine(total))}</div> : <strong>{dayLine(total)}</strong>)}
      <Partial totals={total} />
    </div>
    {menu.meals.map(meal => {
      const tot = mealTotals(meal)
      return <div className="card" key={meal.id}>
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <strong style={wrap}>{meal.name}{meal.time && <span className="dim"> · {meal.time}</span>}</strong>
          {!noSum && <span className="small dim" style={{ flex: 'none' }}>{Math.round(tot.kcal).toLocaleString(dateLocale())} kcal</span>}
        </div>
        {meal.items.map((item, i) => <div key={i}>
          <Item item={item} />
          {(item.subs || []).map((s, j) => <Item key={j} item={s} sub />)}
        </div>)}
        {meal.note && <div className="small dim" style={{ ...wrap, marginTop: 8, whiteSpace: 'pre-wrap' }}>{t('Note')}: {meal.note}</div>}
        <Partial totals={tot} />
      </div>
    })}
  </>
}
