// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import CashEntrySheet from './CashEntrySheet.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../sheets.jsx', () => ({ confirmSheet: vi.fn() }))

/* The categories are one sideways strip: an entry of a far one opened with nothing looking picked. */
it('brings the picked category of an entry into view', () => {
  // happy-dom lays nothing out: a 300 px strip, the picked chip 700 px into it.
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
    return this.matches('.chip.on') ? { left: 700, width: 80 } : { left: 0, width: 0 }
  })
  const host = document.createElement('div')
  const root = createRoot(host)
  const entry = { id: 'entry0000001', type: 'out', amount: 100, date: '2026-12-01', category: 'courses', description: '' }
  act(() => root.render(<CashEntrySheet book={{ categories: [], entries: [entry] }} entry={entry} today="2026-12-27"
    type="out" onSaved={() => {}} onStale={async () => null} close={() => {}} />))
  // The chip's right edge and the strip's 16 px of padding, flush with the right of the strip.
  expect(host.querySelector('.chips').scrollLeft).toBe(700 + 80 + 16 - 300)
  act(() => root.unmount())
  vi.restoreAllMocks()
})
