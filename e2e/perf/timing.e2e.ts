import { browser, expect } from '@wdio/globals'
import { fixture, openInApp, press, waitForPosition } from '../helpers'

const assertPerf = process.env.KUMO_PERF_ASSERT === '1'
const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * 0.95) - 1]

type Perf = { starts: number[]; loads: number[] }
const readPerf = () => browser.execute('return window.__perf') as Promise<Perf>

// In-page recorder: key presses and open calls push a start time; the page image's load event
// (captured at the document, since load does not bubble) pushes an end time.
const INSTALL = `
  window.__perf = { starts: [], loads: [] };
  window.addEventListener('keydown', () => window.__perf.starts.push(performance.now()), true);
  document.addEventListener('load', (e) => {
    if (e.target && e.target.dataset && e.target.dataset.testid === 'page-image') window.__perf.loads.push(performance.now());
  }, true);
`

async function waitLoads(n: number) {
  await browser.waitUntil(async () => (await readPerf()).loads.length >= n, { timeout: 10_000 })
}

/**
 * Time to first page and prefetched page turns, run alone with `pnpm e2e:perf` (it opens the large fixture many
 * times); the targets are asserted only with KUMO_PERF_ASSERT=1, on the reference machine.
 */
describe('timing', () => {
  before(async () => {
    await waitForPosition('1 / 10')
    await browser.execute(INSTALL)
  })

  it('time from open to first page', async () => {
    const names = ['Grande.cbz', 'Saga v02.cbz', 'Grande.cbz', 'Saga v01.cbz', 'Grande.cbz']
    for (const [i, name] of names.entries()) {
      await browser.execute(
        `window.__perf.starts.push(performance.now()); window.__kumoOpen([${JSON.stringify(fixture(name))}]);`,
      )
      await waitLoads(i + 1)
    }
    const p = await readPerf()
    const times = p.loads.map((t, i) => t - p.starts[i])
    console.log(
      `[perf] open -> first page ms: ${times.map((t) => t.toFixed(0)).join(', ')}; p95 ${p95(times).toFixed(0)}`,
    )
    if (assertPerf) expect(p95(times)).toBeLessThanOrEqual(500)
  })

  it('prefetched page turns', async () => {
    await openInApp(fixture('Saga v02.cbz'))
    await waitForPosition('1 / 10')
    await browser.pause(500)
    await browser.execute('window.__perf.starts.length = 0; window.__perf.loads.length = 0;')
    for (let i = 1; i <= 8; i++) {
      await browser.pause(200)
      await press('ArrowRight')
      await waitLoads(i)
    }
    const p = await readPerf()
    const times = p.loads.map((t, i) => t - p.starts[i])
    console.log(
      `[perf] page turn ms: ${times.map((t) => t.toFixed(0)).join(', ')}; p95 ${p95(times).toFixed(0)}`,
    )
    if (assertPerf) expect(p95(times)).toBeLessThanOrEqual(100)
  })
})
