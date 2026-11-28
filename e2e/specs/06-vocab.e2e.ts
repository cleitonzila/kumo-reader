import { $, browser, expect } from '@wdio/globals'
import { position, press } from '../helpers'

/** Vocabulary panel against the fake vocab-service (`KUMO_VOCAB_FAKE=1`): real Rust and UI. */
describe('vocabulary panel', () => {
  const panel = () => $('aside[aria-label="Vocabulário"]')
  const count = () => $('[data-testid="vocab-count"]')
  // The fake service puts one balloon, 死んでいる (死ん + で + いる), on every page and
  // translates it as "EN: 死んでいる".
  const sentence = () => $('button[data-balloon="b0"]')

  it('opens with V and lists the sentences of the page', async () => {
    await $('[data-testid="page-image"]').waitForExist()
    await expect(panel()).not.toBeExisting()
    await press('v')
    await panel().waitForExist()
    // The first run installs the Python environment: allow minutes, not seconds.
    await sentence().waitForExist({ timeout: 180_000 })
    await expect(sentence()).toHaveText(expect.stringContaining('死んでいる'))
    await expect(count()).toHaveText('3 itens · 0 ocultos')
  })

  it('shows the segmented sentence, its pieces and the English translation', async () => {
    await expect($('[data-testid="vocab-word-死ぬ"]')).not.toBeExisting()
    await sentence().click()
    await $('[data-testid="vocab-word-死ぬ"]').waitForExist()
    await expect($('[data-testid="vocab-word-で"]')).toHaveText(
      expect.stringContaining('gramática'),
    )
    await expect(sentence().$$('[data-kind]')).toBeElementsArrayOfSize(3)
    await expect($('[data-testid="vocab-translation"]')).toHaveText(
      expect.stringContaining('EN: 死んでいる'),
      { wait: 10_000 },
    )
  })

  it('filters by JLPT level without asking the service again', async () => {
    await $('button[aria-label="Ocultar N5"]').click()
    await expect(count()).toHaveText('2 itens · 1 oculto')
    await expect($('[data-testid="vocab-word-死ぬ"]')).not.toBeExisting()
    await $('button[aria-label="Ocultar N5"]').click()
    await expect(count()).toHaveText('3 itens · 0 ocultos')
  })

  it('hides grammar with the kind filter', async () => {
    await $('button[aria-label="Ocultar gramática"]').click()
    await expect(count()).toHaveText('2 itens · 1 oculto')
    await expect($('[data-testid="vocab-word-で"]')).not.toBeExisting()
    await $('button[aria-label="Ocultar gramática"]').click()
    await expect(count()).toHaveText('3 itens · 0 ocultos')
  })

  it('marks a name by hand and removes it again', async () => {
    await $('button=Marcar nome').click()
    await $('button[aria-label="Pedaço 1: 死ん"]').click()
    await $('button[aria-label="Pedaço 2: で"]').click()
    await $('button=Salvar nome').click()
    const name = $('[data-testid="vocab-word-死んで"]')
    await name.waitForExist({ timeout: 10_000 })
    await expect($('[data-testid="vocab-word-死ぬ"]')).not.toBeExisting()
    await name.$('button[aria-label="Remover nome"]').click()
    await $('[data-testid="vocab-word-死ぬ"]').waitForExist({ timeout: 10_000 })
    await expect(name).not.toBeExisting()
  })

  it('keeps turning pages while the panel is open', async () => {
    const before = await position()
    await press('ArrowRight')
    await browser.waitUntil(async () => (await position()) !== before, { timeout: 5_000 })
    await sentence().waitForExist({ timeout: 10_000 })
  })

  it('closes with V', async () => {
    await press('v')
    await expect(panel()).not.toBeExisting()
  })
})
