import '@wdio/tauri-plugin'
import { openAndShow } from '../features/open/open'

declare global {
  interface Window {
    __kumoOpen?: (paths: string[]) => Promise<void>
  }
}

/** Same UI path as a drop or the open dialog, callable from WebDriver. */
window.__kumoOpen = openAndShow
