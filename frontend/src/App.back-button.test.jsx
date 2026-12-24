// @vitest-environment happy-dom
// A tap on a page's own back button brings the page it goes to back where it was scrolled to, as
// the edge swipe back (which presses that same button) and the system back already did. Its push
// used to open the page at the top, so Activities scrolled down, then Structural balance and back,
// started over.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.jsx'
import { DEF, useStore } from './store/useStore.js'

vi.mock('./lib/sound.js', async importOriginal => ({ ...(await importOriginal()), setPlayOnSilent: vi.fn(), setVibrate: vi.fn(), setAlarmBuzzer: vi.fn(), setNativeBuzzer: vi.fn() }))
vi.mock('./lib/api.js', async importOriginal => {
  const actual = await importOriginal()
  return { ...actual, api: vi.fn(() => Promise.resolve({})), beacon: vi.fn() }
})

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let host, root, originalS, scrolls
const go = async hash => { await act(async () => { window.location.hash = hash; window.dispatchEvent(new HashChangeEvent('hashchange')); window.dispatchEvent(new PopStateEvent('popstate')) }) }
const scrolledTo = async y => {
  Object.defineProperty(window, 'scrollY', { configurable: true, value: y })
  await act(async () => { window.dispatchEvent(new Event('scroll')) })
}
const frame = () => act(async () => { await new Promise(r => requestAnimationFrame(() => r())) })
const tap = async el => { await act(async () => { el.click() }); await frame() }
// A screen loaded on demand (App.jsx lazyView) renders a few turns after its route does.
const appear = async find => {
  const get = typeof find === 'string' ? () => document.querySelector(find) : find
  for (let i = 0; i < 500 && !get(); i++) await act(async () => { await new Promise(r => setTimeout(r, 10)) })
  return get()
}

beforeEach(async () => {
  originalS = useStore.getState().S
  useStore.setState({ S: JSON.parse(JSON.stringify(DEF)) })
  localStorage.setItem('gym_guest', '1')
  window.location.hash = '#/stats'
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  scrolls = []
  window.scrollTo = vi.fn((x, y) => { scrolls.push([x, y]); Object.defineProperty(window, 'scrollY', { configurable: true, value: y }) })
  await act(async () => { root.render(<App />) })
  await appear('#app .hdr button[aria-label="Performance report"]')   // Stats loads on demand too
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useStore.setState({ S: originalS })
  localStorage.removeItem('gym_guest')
})

describe("a page's own back button", () => {
  it('brings Stats back where it was scrolled, not at the top', async () => {
    const workout = { id: 'w1', d: '2026-07-01', start: Date.UTC(2026, 6, 1, 17), entries: [{ id: '0025', sets: [{ w: 60, r: 5, done: true }] }] }
    await act(async () => { useStore.setState({ S: { ...useStore.getState().S, workouts: [workout] } }) })
    // The Body card has an "Open" button of its own.
    const open = await appear(() => [...document.querySelectorAll('#app .card')]
      .find(c => c.querySelector('h2')?.textContent === 'Structural balance')?.querySelector('button'))
    await scrolledTo(900)
    await tap(open)
    expect(window.location.hash).toBe('#/structural-balance')
    expect(scrolls.at(-1)).toEqual([0, 0])          // a page you open starts at the top
    await tap(await appear('#app [data-back]'))
    expect(window.location.hash).toBe('#/stats')
    expect(scrolls.at(-1)).toEqual([0, 900])
  })

  it('sends /measurements to the Measurements tab of Body, a tab beside Activities', async () => {
    await go('#/measurements')
    const body = await appear(() => [...document.querySelectorAll('#app button[aria-pressed="true"]')].find(b => b.textContent === 'Body'))
    expect(window.location.hash).toBe('#/body?tab=measurements')
    expect(body).toBeTruthy()
    expect(document.querySelector('#app [data-back]')).toBeNull()
  })

  it('takes the progress photos back to Body, the only way in', async () => {
    await go('#/progress-photos')
    const back = await appear('#app [data-back]')
    expect(back.getAttribute('data-back')).toBe('/body')
    await tap(back)
    expect(window.location.hash).toBe('#/body')
  })

  it('a page opened at the top is remembered at the top, though no scroll event says so', async () => {
    const row = text => [...document.querySelectorAll('#app button, #app [role="button"]')].find(b => b.textContent.trim().startsWith(text))
    await go('#/settings/workout')
    await scrolledTo(400)                                    // an earlier visit, left halfway down
    await go('#/settings')
    await tap(await appear(() => row('Workout')))            // opened again: at the top
    expect(window.location.hash).toBe('#/settings/workout')
    await tap(row('Fine-tuning'))
    await tap(document.querySelector('#app [data-back]'))    // back the way it came
    expect(window.location.hash).toBe('#/settings/workout')
    expect(scrolls.at(-1)).toEqual([0, 0])
  })
})
