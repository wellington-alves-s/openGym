// For StudentPages.test.jsx: a screen that shows, as it draws, what a student's page changes outside React.
import React from 'react'
import { EXIDX } from '../../lib/exercises.js'
import { weightDecimals } from '../../lib/format.js'

export default function Probe() {
  return <p data-probe>decimals {weightDecimals()}, guests {Object.keys(EXIDX).filter(id => id.startsWith('guest:')).length}</p>
}
