import { convertFileSrc } from '@tauri-apps/api/core'

/** URL of a page image, served by the `kumo` protocol. */
export function pageUrl(id: number, fingerprint: string, page: number): string {
  return convertFileSrc(`page/${id}/${fingerprint}/${page}`, 'kumo')
}
