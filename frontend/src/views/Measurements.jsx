// The Measurements tab of the Body screen, and the sheet that chooses which measurements to
// track. A check-in is logged or edited through the Register sheet (BodyCheckinSheet.jsx).
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import {
  MEASUREMENT_FIELDS, MEASUREMENT_KEYS, enabledMeasurementFields, latestMeasurement,
  measurementSeries, measurementUnit, measurementValue, toMeasurementDisplay,
  normalizeMeasurementsState, CUSTOM_MEASUREMENT_UNITS, customMeasurementUnits, measurementUnitLabel,
} from '../lib/measurements.js'
import { fmtDate, fmtNum, uid } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { sheetIdOf } from '../lib/assessment-merge.js'
import { assessmentLink } from '../lib/use-body-state.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import LineChart from '../components/LineChart.jsx'
import SheetValuesCard from '../components/SheetValuesCard.jsx'
import Icon from '../components/Icon.jsx'
import { Button, Section, Segmented, SelectRow, Switch, TextField } from '../components/ui.jsx'
import { confirmSheet } from '../sheets.jsx'
import { bodyCheckinSheet } from '../components/BodyCheckinSheet.jsx'

// Every write leaves the list in its one-entry-per-day shape (normalizeMeasurementsState).
const update = (fn, ...rest) => useStore.getState().update(s => { fn(s); normalizeMeasurementsState(s) }, ...rest)
const toast = message => useUI.getState().toast(message)

// The label after a number: empty for a unitless field (#718).
const fieldUnit = (field, profileUnit) => measurementUnitLabel(measurementUnit(profileUnit, field))
const unitOptions = units => units.map(value => ({ value, label: value === 'none' ? t('No unit') : value }))
const withUnit = (value, unit) => unit ? fmtNum(value) + ' ' + unit : fmtNum(value)
const shownValue = (entry, field, profileUnit) => {
  const value = measurementValue(entry, field.key)
  if (value == null) return null
  return toMeasurementDisplay(value, profileUnit, field)
}

function ManageMeasurements({ close }) {
  const S = useStore(s => s.S)
  const [name, setName] = useState('')
  const [unit, setUnit] = useState(() => measurementUnit(S.unit))
  const groups = [...new Set(MEASUREMENT_FIELDS.map(f => f.group))]
  const toggleBuiltin = (key, on) => update(state => {
    const set = new Set(state.measurementEnabled || [])
    if (on) set.add(key); else set.delete(key)
    state.measurementEnabled = [...set]
  })
  const toggleCustom = (id, on) => update(state => {
    const item = state.customMeasurements.find(c => c.id === id)
    if (item) item.enabled = on
  })
  const setCustomUnit = (id, value) => update(state => {
    const item = state.customMeasurements.find(c => c.id === id)
    if (item && customMeasurementUnits(item, state.measurements).includes(value)) item.unit = value
  })
  const add = () => {
    const clean = name.trim()
    if (!clean) return
    if (S.customMeasurements.some(c => c.name.toLowerCase() === clean.toLowerCase()) ||
      MEASUREMENT_FIELDS.some(f => f.label.toLowerCase() === clean.toLowerCase())) {
      toast(t('A custom measurement with that name already exists.')); return
    }
    update(state => { state.customMeasurements.push({ id: uid(), name: clean.slice(0, 60), enabled: true, unit }) })
    setName('')
  }
  return <>
    <h3>{t('Choose measurements')}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('Keep the logging form focused on the measurements you actually track.')}</div>
    {groups.map(group => <Section title={t(group)} key={group} className="measure-options">
      {MEASUREMENT_FIELDS.filter(f => f.group === group).map(field => <div className="lrow" key={field.key}>
        <span className="lrow-m"><span className="lrow-t">{t(field.label)}</span></span>
        <Switch checked={(S.measurementEnabled || []).includes(field.key)} onChange={on => toggleBuiltin(field.key, on)} />
      </div>)}
      {group === 'Other' && S.customMeasurements.map(field => <div key={field.id}>
        <div className="lrow">
          <span className="lrow-m"><span className="lrow-t">{field.name}</span><span className="lrow-s">{t('Custom')}</span></span>
          <Switch checked={field.enabled !== false} onChange={on => toggleCustom(field.id, on)} />
        </div>
        <SelectRow title={t('Measurement unit')} value={measurementUnit(S.unit, field)}
          options={unitOptions(customMeasurementUnits(field, S.measurements))}
          onChange={value => setCustomUnit(field.id, value)} />
      </div>)}
    </Section>)}
    <div className="muted small" style={{ marginBottom: 12 }}>{t('Logged values keep their type. Add a new measurement to use a different type.')}</div>
    <h4 className="sec">{t('Custom measurement')}</h4>
    <div className="sect-b">
      <SelectRow title={t('Measurement unit')} value={unit} onChange={setUnit}
        options={unitOptions(CUSTOM_MEASUREMENT_UNITS)} />
    </div>
    <div className="row" style={{ gap: 8, alignItems: 'stretch' }}>
      <TextField value={name} maxLength={60} placeholder={t('Custom measurement')} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add() }} />
      <Button icon="plus" onClick={add} disabled={!name.trim()}>{t('Add')}</Button>
    </div>
    <div style={{ height: 14 }} />
    <Button variant="primary" onClick={close}>{t('Done')}</Button>
  </>
}

export function manageMeasurementsSheet() {
  return useUI.getState().openSheet(close => <ManageMeasurements close={close} />)
}

// With a `view` (lib/student-view.js) they are a student's, read by the trainer. `data` is what Body
// shows, the trainer's assessments joined in (lib/use-body-state.js); what is written is the store's own.
export default function MeasurementsTab({ view, data }) {
  const nav = useNavigate()
  const own = useStore(s => s.S)
  const S = data || own
  const [range, setRange] = useState(90)
  const available = useMemo(() => {
    const out = enabledMeasurementFields(S)
    for (const field of MEASUREMENT_FIELDS) {
      if (latestMeasurement(S, field.key) && !out.some(f => f.key === field.key)) out.push(field)
    }
    for (const custom of S.customMeasurements || []) {
      const key = 'other:' + custom.id
      if (latestMeasurement(S, key) && !out.some(f => f.key === key)) out.push({ key, label: custom.name, unit: custom.unit, custom: true, group: 'Other' })
    }
    return view ? out.filter(f => latestMeasurement(S, f.key)) : out
  }, [S, view])
  const fallback = available.find(f => f.key === 'waist')?.key || available[0]?.key || null
  const [selected, setSelected] = useState(fallback)
  const key = available.some(f => f.key === selected) ? selected : fallback
  const field = available.find(f => f.key === key)
  const points = key ? measurementSeries(S, key, range).map(p => (sheetIdOf(S, p.d, [key]) ? { ...p, note: t('Trainer assessment') } : p)) : []
  const unit = fieldUnit(field, S.unit)
  const all = key ? measurementSeries(S, key) : []
  const latest = all.at(-1)
  const previous = all.at(-2)
  const delta = latest && previous ? Math.round((latest.y - previous.y) * 10) / 10 : null
  const recent = [...S.measurements].reverse()

  const remove = entry => confirmSheet({
    title: t('Delete measurements?'),
    message: t('Deletes the measurements logged on {0}.', fmtDate(entry.d, true)),
    confirmText: t('Delete'), danger: true,
    onConfirm: () => { update(state => { state.measurements = state.measurements.filter(e => e.d !== entry.d) }); toast(t('Measurements deleted')) },
  })

  return <>
    <div className="card">
      <div className="row between" style={{ marginBottom: 10 }}>
        <div>
          <div className="muted small">{field ? t(field.label) : t('Body measurements')}</div>
          <div className="big" style={{ marginTop: 3 }}>{latest ? <>{fmtNum(latest.y)} <span className="muted" style={{ fontSize: '1rem' }}>{unit}</span></> : '–'}</div>
          {delta != null && delta !== 0 && <div className="small" style={{ marginTop: 3, color: 'var(--label-2)' }}>{delta > 0 ? '+' : ''}{withUnit(delta, unit)} {t('since previous')}</div>}
        </div>
        {!view && <Button size="sm" icon="plus" onClick={() => bodyCheckinSheet()}>{t('Log')}</Button>}
      </div>
      {available.length > 0 && <div className="sect-b measure-select"><SelectRow
        title={t('Measurement')} sheetTitle={t('Choose measurement')} value={key} onChange={setSelected}
        options={available.map(f => ({ value: f.key, label: t(f.label) }))} />
      </div>}
      <Segmented className="seg-range" value={range} onChange={setRange}
        options={[{ value: 30, label: '1M' }, { value: 90, label: '3M' }, { value: 365, label: '1Y' }, { value: 0, label: t('All') }]} />
      <div className="chart"><LineChart points={points} h={170} unit={unit} color="var(--teal)" /></div>
    </div>

    {!view && !available.length && <div className="card">
      <div className="muted small">{t('Choose the measurements you want to track, then log your first check-in.')}</div>
      <div style={{ height: 10 }} /><Button onClick={manageMeasurementsSheet}>{t('Choose measurements')}</Button>
    </div>}

    <SheetValuesCard S={S} />

    <div className="row between" style={{ margin: '18px 2px 10px' }}>
      <h4 className="sec" style={{ margin: 0 }}>{t('Measurement history')}</h4>
      {!view && <Button size="sm" variant="ghost" icon="gear" onClick={manageMeasurementsSheet}>{t('Fields')}</Button>}
    </div>
    {recent.length ? <div className="list">{recent.map(entry => {
      // From a trainer's assessment: only its own values, whatever fields are on, with no edit or delete. What the
      // student logged that day stays in the charts and in Check-in.
      const sheet = sheetIdOf(S, entry.d, MEASUREMENT_KEYS)
      const read = sheet && MEASUREMENT_FIELDS.filter(f => sheetIdOf(S, entry.d, [f.key]))
      const count = read ? read.length : MEASUREMENT_KEYS.filter(k => entry[k] != null).length + (entry.other || []).filter(o => o.value != null).length
      const previewFields = (read || enabledMeasurementFields(S)).map(f => ({ field: f, value: shownValue(entry, f, S.unit) })).filter(x => x.value != null).slice(0, 3)
      return <div className="card measure-history" key={entry.d} {...tappable(sheet && (() => nav(...assessmentLink(view, sheet))))}>
        <div className="row between">
          <div><b>{fmtDate(entry.d, true)}</b><div className="small dim" style={{ marginTop: 2 }}>{t(count === 1 ? '{0} measurement' : '{0} measurements', count)}{sheet && ' · ' + t('Trainer assessment')}</div></div>
          {sheet ? <Icon name="chevronRight" className="chev" /> : !view && <div className="row" style={{ gap: 4 }}>
            <button className="iconbtn" onClick={() => bodyCheckinSheet(entry.d)} aria-label={t('Edit')}><Icon name="pencil" /></button>
            <button className="iconbtn" style={{ color: 'var(--red)' }} onClick={() => remove(entry)} aria-label={t('Delete')}><Icon name="trash" /></button>
          </div>}
        </div>
        {previewFields.length > 0 && <div className="measure-preview">{previewFields.map(({ field: f, value }) => <span key={f.key}>{t(f.label)} <b>{withUnit(value, fieldUnit(f, S.unit))}</b></span>)}</div>}
      </div>
    })}</div> : <div className="empty small">{t('No measurements yet')}</div>}
  </>
}
