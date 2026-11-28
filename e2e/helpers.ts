import { browser, $ } from '@wdio/globals'
import { join } from 'node:path'
import { SAVE_DELAY_MS } from '../src/features/reader/progressSaver'
import { fixtures } from './wdio.conf'

export const fixture = (name: string) => join(fixtures, name)

/** "page / total" from the progress slider (its counter may be faded out). */
export async function position(): Promise<string> {
  const slider = await $('input[type="range"]')
  await slider.waitForExist()
  const [value, max] = await Promise.all([slider.getProperty('value'), slider.getAttribute('max')])
  return `${value} / ${max}`
}

export async function waitForPosition(expected: string) {
  await browser.waitUntil(async () => (await position()) === expected, {
    timeout: 10_000,
    timeoutMsg: `expected position ${expected}, got ${await position().catch(() => '?')}`,
  })
}

export async function press(key: string, times = 1) {
  for (let i = 0; i < times; i++) await browser.keys([key])
}

/** Gives the reader's coalesced progress save time to land. */
export const waitForSave = () => browser.pause(SAVE_DELAY_MS + 500)

/** Opens files through the same UI path as a drop (e2e builds only). */
export async function openInApp(path: string) {
  await browser.execute((p) => window.__kumoOpen!([p]), path)
}

declare global {
  interface Window {
    __kumoOpen?: (paths: string[]) => Promise<void>
  }
}
