import { $, browser, expect } from '@wdio/globals'
import { fixture, openInApp, press, waitForPosition } from '../helpers'

describe('broken files', () => {
  it('a corrupt page shows a placeholder and reading continues', async () => {
    await waitForPosition('1 / 10')
    await openInApp(fixture('Corrompido.cbz'))
    await waitForPosition('1 / 10')
    await press('ArrowRight', 3)
    await waitForPosition('4 / 10')
    await expect($('[role="img"]')).toHaveAttribute(
      'aria-label',
      'Não foi possível exibir esta página',
    )
    await press('ArrowRight')
    await waitForPosition('5 / 10')
    await expect($('[data-testid="page-image"]')).toBeExisting()
  })

  it('a renamed RAR shows the error screen and the app keeps working', async () => {
    await openInApp(fixture('antigo.cbz'))
    const alert = await $('[role="alert"]')
    await alert.waitForExist()
    await expect(alert).toHaveText(expect.stringContaining('parece ser um arquivo RAR (CBR)'))
    await openInApp(fixture('Saga v02.cbz'))
    await waitForPosition('1 / 10')
    expect(await browser.getTitle()).toBe('Kumo Reader')
  })
})
