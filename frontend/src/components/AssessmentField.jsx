// The number field of a physical assessment and what is said under a wrong one.
import { useId } from 'react'
import { NumberField } from './ui.jsx'

export const FieldError = ({ id, children }) => <div id={id} className="small" role="alert" style={{ marginTop: 4, color: 'var(--red)', overflowWrap: 'anywhere' }}>{children}</div>

// `wrong` marks the field, and `error` says why under it; a reason said elsewhere is named by its id, `errorId`.
export function ValueField({ label, unit, wrong, error, errorId, hint, ...rest }) {
  const id = useId()
  return <div style={{ minWidth: 0 }}>
    <label className="measure-field">
      <span>{label}</span>
      <span className="measure-input">
        <NumberField nullable {...rest} aria-invalid={wrong || undefined} aria-describedby={error || hint ? id : errorId} />
        <i>{unit}</i>
      </span>
    </label>
    {error ? <FieldError id={id}>{error}</FieldError> : hint && <div id={id} className="small dim" style={{ marginTop: 4 }}>{hint}</div>}
  </div>
}
