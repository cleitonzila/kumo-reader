import { $, expect } from '@wdio/globals'
import { press, waitForPosition, waitForSave } from '../helpers'

describe('after a restart', () => {
  it('resumes at the saved page', async () => {
    await waitForPosition('7 / 10')
  })

  it('advancing past the last page shows the end panel', async () => {
    await press('End')
    await waitForPosition('10 / 10')
    await press('ArrowRight')
    const panel = await $('[data-testid="end-panel"]')
    await panel.waitForExist()
    await expect(panel).toHaveText(expect.stringContaining('Fim do livro'))
    await panel.$('button').click()
    await $('[data-testid="end-panel"]').waitForExist({ reverse: true })
    // Spec 03 starts from the finished book: closeBook must land before this session ends.
    await waitForSave()
  })
})
