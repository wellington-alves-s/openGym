// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { confirmSheet } from './sheets.jsx'
import { useUI } from './store/useUI.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/* A confirm title can quote a name typed by hand (a cash category, up to 40 characters). One long word
   must break inside the dialog: on a 375 px phone it ran past the edge and was cut off. */
it('lets one long word in the title break instead of running off the dialog', () => {
  const name = 'Supercalifragilisticoexpialidocioso12345'
  confirmSheet({ title: `Delete the category ${name}?` })
  const host = document.createElement('div')
  const root = createRoot(host)
  act(() => root.render(useUI.getState().sheets.at(-1).render(() => {})))
  const title = host.querySelector('h3')
  expect(title.textContent).toContain(name)
  expect(title.style.overflowWrap).toBe('anywhere')
  act(() => root.unmount())
  useUI.getState().closeAll()
})
