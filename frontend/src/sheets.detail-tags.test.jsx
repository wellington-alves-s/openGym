// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEF, useStore } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { exerciseDetailSheet } from './sheets.jsx'
import { exOr } from './lib/exercises.js'
import { muscleTargets } from './lib/muscles.js'

// QA 10-06: the bench press showed "Chest" twice on its detail page, once as the body part and
// once as the main muscle. The muscles are now words under the title, so the tags are only two.
describe('the exercise detail tags', () => {
  let root, host
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    useStore.setState({ S: structuredClone(DEF), user: null })
    useUI.setState({ sheets: [] })
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })
  afterEach(() => { act(() => root.unmount()); host.remove() })
  const tagsOf = id => {
    exerciseDetailSheet(exOr(id), 'howto')
    act(() => root.render(<React.Fragment key={id}>{useUI.getState().sheets.at(-1).render(() => {})}</React.Fragment>))
    return [...host.querySelectorAll('.tag')]
  }

  it('say Chest once on a bench press, with the body part first', () => {
    const tags = tagsOf('0025')
    expect(tags.map(x => x.textContent)).toEqual(['chest', 'barbell'])
    expect(tags.map(x => x.classList.contains('acc'))).toEqual([true, false])
  })

  it('never repeat a word, and no muscle is both primary and secondary', () => {
    for (const id of ['0025', '0030', '1254', '0001', '0043', '0032']) {
      const l = tagsOf(id).map(x => x.textContent.toLowerCase())
      expect(l, id).toHaveLength(2)
      expect(new Set(l).size, id).toBe(2)
      const { primary, secondary } = muscleTargets(exOr(id))
      expect(primary.length, id).toBeGreaterThan(0)
      expect(new Set([...primary, ...secondary]).size, id).toBe(primary.length + secondary.length)
    }
  })
})
