import { $, expect } from '@wdio/globals'
import { press, waitForPosition, waitForSave } from '../helpers'

describe('opening a cbz handed over by the OS', () => {
  it('shows page 1 with no question asked', async () => {
    await waitForPosition('1 / 10')
    await expect($('[role="dialog"]')).not.toBeExisting()
    const src = await $('[data-testid="page-image"]').getAttribute('src')
    expect(src).toMatch(/page.*1$/)
  })

  it('reads forward and saves progress', async () => {
    await press('ArrowRight', 6)
    await waitForPosition('7 / 10')
    await waitForSave()
  })
})
