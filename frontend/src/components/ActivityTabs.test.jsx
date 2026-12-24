// @vitest-environment happy-dom
// The Activities / History / Body strip at the top of the three screens.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ActivityTabs from './ActivityTabs.jsx'

const mocks = vi.hoisted(() => ({ nav: vi.fn(), path: '/history' }))
vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.nav, useLocation: () => ({ pathname: mocks.path }) }))

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let host, root
const button = label => [...host.querySelectorAll('button')].find(b => b.textContent === label)

beforeEach(() => {
  mocks.nav.mockClear()
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  act(() => root.render(<ActivityTabs />))
})
afterEach(() => { act(() => root.unmount()); host.remove() })

describe('ActivityTabs', () => {
  it('marks the tab of the current path', () => {
    expect([...host.querySelectorAll('button')].map(b => b.textContent)).toEqual(['Activities', 'History', 'Body'])
    expect(button('History').getAttribute('aria-pressed')).toBe('true')
    expect(button('Body').getAttribute('aria-pressed')).toBe('false')
  })

  it('switches tab without piling up history', () => {
    act(() => button('Body').click())
    expect(mocks.nav).toHaveBeenCalledExactlyOnceWith('/body', { replace: true })
  })

  // Navigating to the bare path again would drop /body?tab=advanced back to Weight.
  it('does nothing on a tap on the tab already open', () => {
    act(() => button('History').click())
    expect(mocks.nav).not.toHaveBeenCalled()
  })
})
