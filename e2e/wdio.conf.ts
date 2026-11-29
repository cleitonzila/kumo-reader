import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from '@wdio/globals'

/** End-to-end runs against the real app. Build first with `pnpm e2e:build`. */
const root = resolve(import.meta.dirname, '..')
const run = join(root, 'e2e', '.run')
export const fixtures = join(run, 'fixtures')
const dataDir = join(run, 'data')
const userCargo = join(
  homedir(),
  '.cargo',
  'bin',
  process.platform === 'win32' ? 'cargo.exe' : 'cargo',
)
const cargo = process.env.CARGO ?? (existsSync(userCargo) ? userCargo : 'cargo')
// Inherited by the spawned app: e2e builds keep their database here, never in the user's data dir.
process.env.KUMO_DATA_DIR = dataDir
// The vocabulary panel talks to a fake vocab-service (no models) on its own port, so it never
// adopts the service of a copy of the app the developer has open.
process.env.KUMO_VOCAB_FAKE = '1'
const VOCAB_PORT = 8799
const exe = process.platform === 'win32' ? 'kumo-app.exe' : 'kumo-app'

export const config: WebdriverIO.Config = {
  runner: 'local',
  specs: ['./specs/*.e2e.ts'],
  maxInstances: 1,
  framework: 'mocha',
  mochaOpts: { timeout: 60_000 },
  reporters: ['spec'],
  logLevel: 'warn',
  services: ['@wdio/tauri-service'],
  capabilities: [
    {
      browserName: 'tauri',
      'tauri:options': { application: join(root, 'target', 'debug', exe) },
      'wdio:tauriServiceOptions': { appArgs: [join(fixtures, 'Saga v01.cbz')] },
    } as WebdriverIO.Capabilities,
  ],
  // The bundler wraps named functions in __name(); give in-page scripts a no-op version.
  async before() {
    await browser.execute('window.__name = window.__name || ((f) => f)')
  },
  // The app is single-instance: a leftover process from the previous spec would receive the next
  // launch instead. Give it time to exit after the session ends, then terminate it.
  afterSession() {
    if (process.platform === 'win32') {
      // No pgrep: match the debug binary by image name (a user's installed copy is
      // "Kumo Reader.exe"), and take its process tree, vocab-service included.
      const alive = () =>
        spawnSync('tasklist', ['/FI', `IMAGENAME eq ${exe}`, '/NH'])
          .stdout.toString()
          .includes(exe)
      const sleep = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250)
      for (let i = 0; i < 12 && alive(); i++) sleep()
      if (alive()) spawnSync('taskkill', ['/F', '/T', '/IM', exe])
      for (let i = 0; i < 20 && alive(); i++) sleep()
      return
    }
    // Match only apps launched with the test fixtures, never a copy the developer has open.
    const pattern = join('e2e', '.run', 'fixtures')
    const alive = () => spawnSync('pgrep', ['-f', pattern]).status === 0
    for (let i = 0; i < 12 && alive(); i++) spawnSync('sleep', ['0.25'])
    if (alive()) spawnSync('pkill', ['-TERM', '-f', pattern])
    for (let i = 0; i < 20 && alive(); i++) spawnSync('sleep', ['0.25'])
    // The app must take its vocab-service with it.
    const service = join('e2e', '.run', 'data', 'vocab')
    for (let i = 0; i < 20 && spawnSync('pgrep', ['-f', service]).status === 0; i++)
      spawnSync('sleep', ['0.25'])
    if (spawnSync('pgrep', ['-f', service]).status === 0)
      console.warn('[e2e] vocab-service still running after the app quit')
  },
  // Runs once, in the launcher: fresh fixtures and an empty data dir shared by the ordered specs.
  onPrepare() {
    rmSync(run, { recursive: true, force: true })
    mkdirSync(join(dataDir, 'vocab'), { recursive: true })
    writeFileSync(
      join(dataDir, 'vocab', 'vocab-config.json'),
      JSON.stringify({ service_port: VOCAB_PORT }),
    )
    execFileSync(
      cargo,
      [
        'run',
        '-q',
        '-p',
        'kumo-core',
        '--example',
        'make_fixtures',
        '--features',
        'fixtures',
        '--',
        fixtures,
      ],
      {
        cwd: root,
        stdio: 'inherit',
      },
    )
  },
}
