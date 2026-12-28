// The student's food diary, one day at a time. The date on screen is this component's state, and it
// is the date every record goes to, even when the app stays open past midnight.
import { useEffect, useReducer, useState, useSyncExternalStore } from 'react'
import { adjustChanges, dayRefresh, dayView, lastMenuName, logMeal, logWater, asPlanned as matchesPlan, plannedItems, recentItems, switchMenu } from '../lib/diary.js'
import { waitingEntries } from '../lib/diary-queue.js'
import { diarySession, useDiary } from '../lib/diary-session.js'
import { readDietCache, subscribeDiet } from '../lib/diet-cache.js'
import { mealTotals } from '../lib/diet.js'
import { fmtDate, todayISO } from '../lib/format.js'
import { goalBase, sameGoal } from '../lib/goals.js'
import { t, tn } from '../lib/i18n.js'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import DiaryMealSheet, { MealNameSheet, addDays, diaryRange, whole } from './DiaryMealSheet.jsx'
import { Item } from './DietView.jsx'
import { exportDiary } from './diary-export.js'
import GoalAdjustSheet from './GoalAdjustSheet.jsx'
import GoalPanel from './GoalPanel.jsx'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'
import WaterSheet from './WaterSheet.jsx'

const MEALS_A_DAY = 20   // DIARY_LIMITS.mealsPerDay in api/diary.js
const wrap = { minWidth: 0, overflowWrap: 'anywhere' }

// The adjusted goals, unknown until the server's bank was read.
export const goalsOf = state => (state.foodsRead ? state.foods.goals ?? {} : undefined)
export const mealNames = () => [t('Breakfast'), t('Morning snack'), t('Lunch'), t('Afternoon snack'), t('Dinner')]

/** The day as dayView reads it, from what the diary and the plan cache hold now. */
export function viewOf(state, date, planRec) {
  const month = state.months[date.slice(0, 7)]
  return {
    month,
    day: month && Object.hasOwn(month.days, date) ? month.days[date] : undefined,
    view: dayView({ date, today: todayISO(), month, planRec, lastMenu: lastMenuName(state.months, date), mealNames: mealNames(), goals: goalsOf(state) }),
  }
}

// The foods whose change, or whose measures, the server refused. A removed one, or one of TACO, has
// its name only in what was eaten, if there.
function refusedFoods({ queue, foods, months }) {
  const names = Object.values(queue).filter(c => c.refused && !c.date && c.kind !== 'goal').map(c => {
    const id = c.kind === 'food' ? c.id : c.food
    const kept = Object.hasOwn(foods.foods, id) ? foods.foods[id].food : null
    return kept?.name || recentItems(months, Infinity).find(i => i.food === id)?.name || t('Food')
  })
  return [...new Set(names)]
}

const Warn = ({ children, color = 'var(--orange)' }) => <div className="card small" role="status" style={{ color, ...wrap }}>{children}</div>

function Meal({ row, refused, onAte, onEdit, onSkip, onUnmark }) {
  const { name, time, planned, entry } = row
  const totals = entry && !entry.skipped ? mealTotals(entry) : null
  return <div className="card" data-slot={row.slot}>
    <div className="row between" style={{ alignItems: 'flex-start' }}>
      <span style={wrap}><strong>{name}</strong>{time && <span className="dim"> · {time}</span>}</span>
      <span className="small dim" style={{ flex: 'none' }}>
        {totals ? `${whole(totals.kcal)} kcal` : entry ? t('Skipped') : planned && t('Plan: {0} kcal', whole(mealTotals(planned).kcal))}
      </span>
    </div>
    {totals && <>
      {entry.items.map((item, i) => <Item key={i} item={item} />)}
      {planned && <div style={{ marginTop: 8 }}><span className={'tag nocap' + (entry.asPlanned ? ' acc' : '')}>{entry.asPlanned ? t('as planned') : t('with changes')}</span></div>}
      {totals.partial && <div className="small dim">{t('Does not include items without values.')}</div>}
    </>}
    {entry?.note && <div className="small dim" style={{ ...wrap, marginTop: 8, whiteSpace: 'pre-wrap' }}>{t('Note')}: {entry.note}</div>}
    {refused && <div className="small" role="alert" style={{ marginTop: 8, color: 'var(--red)' }}>{t('Not saved')}</div>}
    {onEdit && <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
      {!entry && planned && <Button size="sm" variant="primary" icon="check" onClick={onAte}>{t('Ate as planned')}</Button>}
      <Button size="sm" variant="tinted" icon="pencil" onClick={onEdit}>{t('Edit')}</Button>
      {!entry && <Button size="sm" onClick={onSkip}>{t('Skip meal')}</Button>}
      {entry && <Button size="sm" onClick={onUnmark}>{t('Unmark')}</Button>}
    </div>}
  </div>
}

export default function DiaryDay({ uid }) {
  const session = diarySession(uid)
  const state = useDiary(uid)
  const planRec = useSyncExternalStore(subscribeDiet, () => readDietCache(uid))
  const [date, setDate] = useState(todayISO)
  const [, redraw] = useReducer(n => n + 1, 0)
  const monthKey = date.slice(0, 7)
  // Reads the month shown, and again when the network comes or goes.
  useEffect(() => { session.loadMonth(monthKey).catch(() => {}) }, [session, monthKey, state.offline])

  const today = todayISO()
  const { min, max } = diaryRange()
  const { month, view } = viewOf(state, date, planRec)
  // Until the first read is over, a day logged elsewhere would pass for blank and get today's menu
  // written over it. After a failed read the months kept on the device still work; an older one is absent.
  const settled = state.settled.includes(monthKey)
  const open = !!month && settled
  const waiting = state.stuck ? waitingEntries(state.queue) : 0
  const refused = key => !!state.queue[key]?.refused

  const write = changes => {
    if (changes.length) session.write(changes).catch(() => useUI.getState().toast(t('Could not save. Try again.')))
  }
  // Rebuilt at the moment of writing: a sync or a new plan may have come since the screen was drawn.
  const mine = () => useStore.getState().user?.id === uid
  const current = () => viewOf(session.getState(), date, readDietCache(uid))
  const log = (row, fields) => {
    if (!mine()) return
    const now = current()
    const fresh = now.view.rows.find(r => r.slot === row.slot) || row
    const full = fields && { ...fields, asPlanned: fields.asPlanned ?? (!!fresh.planned && matchesPlan(fields.items, fresh.planned)) }
    write(logMeal({ date, view: now.view, day: now.day, row: fresh, fields: full, now: Date.now() }))
  }
  // Past midnight the screen may still show today's menus on what is now a past day, which keeps its
  // own copy: nothing of the newer plan is written over it, the screen catches up instead.
  const pick = menu => {
    if (!mine()) return
    const now = viewOf(session.getState(), date, planRec)
    if (!now.view.canSwitch) return redraw()
    write(switchMenu({ date, view: now.view, day: now.day, menu, planRec, goals: goalsOf(session.getState()), now: Date.now() }))
  }

  const ate = slot => {
    const now = current()
    const row = now.view.rows.find(r => r.slot === slot)
    if (now.view.ref !== view.ref || !row?.planned) return redraw()
    log(row, { skipped: false, asPlanned: true, items: plannedItems(row.planned), note: '' })
  }

  const sheet = render => useUI.getState().openSheet(render)
  const toast = text => useUI.getState().toast(text)
  // `total` gets the water there is at the tap, not the one drawn.
  const drink = total => {
    if (!mine()) return
    const now = current()
    write(logWater({ date, view: now.view, day: now.day, ml: total(now.view.water), now: Date.now() }))
  }

  // An adjustment is for now on: a past day keeps its own, and a newer copy than this device's plan would hide it.
  const canAdjust = shown => date >= todayISO() && (!readDietCache(uid) || shown.canSwitch)
  // `menu` is the one the student saw. Its numbers must still be the prescribed ones, or what was typed
  // over the old would count as an adjustment of the new. `values: {}` goes back to the prescribed.
  // `clock` stamps what is written: at 0, just past what this device knows.
  const saveGoal = async (menu, values, clock) => {
    if (!mine()) return
    const rec = readDietCache(uid)
    const fresh = menu && rec ? rec.plan.menus.find(m => m.id === menu.id) : menu
    // without a menu, a plan that came meanwhile would hide what is saved
    const changed = menu ? !(fresh && sameGoal(goalBase(menu), goalBase(fresh))) : !!rec
    if (changed) return toast(t('The trainer changed the goal and your adjustment is gone'))
    await session.write(adjustChanges({ menu: fresh, menus: rec?.plan.menus, publishedAt: rec?.at, goals: goalsOf(session.getState()), values, now: clock() }))
    // The copies of the days with a record follow. Tomorrow may be of a month not read yet.
    const days = [todayISO(), addDays(todayISO(), 1)]
    for (const m of new Set(days.map(d => d.slice(0, 7)))) {
      if (!session.getState().settled.includes(m)) await session.loadMonth(m)
    }
    if (!mine()) return
    const changes = days.flatMap(d => {
      const now = viewOf(session.getState(), d, readDietCache(uid))
      return dayRefresh({ date: d, view: now.view, day: now.day, now: clock() })
    })
    if (changes.length) await session.write(changes)
  }
  const save = (menu, values, clock = Date.now) => saveGoal(menu, values, clock).catch(() => toast(t('Could not save. Try again.')))
  const adjust = async () => {
    if (!mine()) return
    // without the goals there are, saving could remove one unseen
    if (!(await session.readFoods())) return toast(t('Could not load your goal. Check your connection and try again.'))
    if (!mine()) return
    const { view: now } = current()
    if (!canAdjust(now)) return redraw()
    sheet(close => <GoalAdjustSheet goal={now.goal} prescribed={now.prescribed} canReset={!!(now.menu && now.adjusted)} close={close} onSave={values => save(now.menu, values)} />)
  }
  // OK is no new goal: it must lose to an adjustment made meanwhile on another device.
  const dismissDropped = () => {
    const { view: now } = current()
    if (now.dropped) save(now.menu, {}, () => 0)
  }
  const editWater = () => {
    const { water } = current().view   // read once: the sheet compares what it saves with it
    sheet(close => <WaterSheet ml={water} close={close} onSave={ml => drink(() => ml)} />)
  }
  const edit = row => sheet(close => <DiaryMealSheet uid={uid} date={date} row={row} planRec={planRec} close={close} onSave={fields => log(row, fields)} />)
  const another = () => sheet(close => <MealNameSheet close={close} onName={name => edit({
    slot: 'x-' + Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join(''),
    name, time: null, planned: null, entry: null, extra: true,
  })} />)

  return <>
    {!state.persistent && <Warn>{t('This device cannot keep the diary. What is not sent is lost when the app closes.')}</Warn>}
    {waiting > 0 && <Warn>
      {tn('{0} food diary entry has not reached your server yet.', '{0} food diary entries have not reached your server yet.', waiting)}
      <div style={{ marginTop: 8 }}><Button size="sm" icon="reset" onClick={() => session.flush().catch(e => console.warn('diary send', e))}>{t('Try again')}</Button></div>
    </Warn>}
    {refusedFoods(state).map(name => <Warn key={name} color="var(--red)">{name}: {t('Not saved')}</Warn>)}
    {Object.values(state.queue).some(c => c.refused && c.kind === 'goal') && <Warn color="var(--red)">{t('Goal: {0}', t('Not saved'))}</Warn>}
    <div className="row between" style={{ marginBottom: 10 }}>
      <button className="iconbtn" disabled={date <= min} onClick={() => setDate(addDays(date, -1))} aria-label={t('Previous day')}><Icon name="chevronLeft" /></button>
      <strong style={{ textAlign: 'center' }}>{date === today && t('Today') + ' · '}{fmtDate(date, true, date.slice(0, 4) !== today.slice(0, 4))}</strong>
      <button className="iconbtn" disabled={date >= max} onClick={() => setDate(addDays(date, 1))} aria-label={t('Next day')}><Icon name="chevronRight" /></button>
    </div>
    {!open ? <div className="card muted" role="status">{settled ? t('This month needs a connection.') : t('Loading…')}</div> : <>
      {/* a past day whose copy is of an older publication keeps its one menu */}
      {(view.menus.length > 1 || (view.menu && !view.canSwitch)) && <div className="chips" style={{ marginBottom: 8 }}>
        {view.menus.map(m => <button type="button" key={m.id} className={'chip nocap' + (m.id === view.menu.id ? ' on' : '')} aria-pressed={m.id === view.menu.id}
          disabled={!view.canSwitch} onClick={() => pick(m)}>{m.name}</button>)}
      </div>}
      {refused(`d|${date}`) && <Warn color="var(--red)">{t('Not saved')}</Warn>}
      {view.dropped && <Warn>
        {t('The trainer changed the goal and your adjustment is gone')}
        <div style={{ marginTop: 8 }}><Button size="sm" onClick={dismissDropped}>{t('OK')}</Button></div>
      </Warn>}
      <GoalPanel view={view} waterRefused={refused(`w|${date}`)} onAdjust={canAdjust(view) ? adjust : undefined}
        onWater={add => drink(ml => ml + add)} onEditWater={editWater} />
      {view.rows.map(row => <Meal key={row.slot} row={row} refused={refused(`m|${date}|${row.slot}`)}
        onAte={() => ate(row.slot)}
        onSkip={() => log(row, { skipped: true, asPlanned: false, items: [], note: '' })}
        onUnmark={() => log(row, null)}
        onEdit={() => edit(row)} />)}
      {view.rows.filter(r => r.entry).length < MEALS_A_DAY && <Button icon="plus" onClick={another}>{t('Another meal')}</Button>}
    </>}
    {/* every month, not only the one on screen */}
    <Button variant="ghost" icon="share" onClick={() => exportDiary(uid)}>{t('Export diary (CSV)')}</Button>
  </>
}
