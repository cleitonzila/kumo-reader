import { expect, test } from 'vitest'
/// <reference types="node" />
import { readFileSync } from 'node:fs'

const css = readFileSync(`${process.cwd()}/src/theme/tokens.css`, 'utf8')

function palette(theme: 'light' | 'dark'): Record<string, string> {
  const block = css.match(new RegExp(`\\[data-theme='${theme}'\\]\\s*\\{([^}]*)\\}`))![1]
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]),
  )
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

test.each(['light', 'dark'] as const)('tokens meet WCAG AA in the %s theme', (theme) => {
  const p = palette(theme)
  for (const bg of ['bg', 'surface', 'surface-2']) {
    expect(contrast(p.text, p[bg]), `text on ${bg}`).toBeGreaterThanOrEqual(4.5)
    expect(contrast(p.muted, p[bg]), `muted on ${bg}`).toBeGreaterThanOrEqual(4.5)
    expect(contrast(p['text-2'], p[bg]), `text-2 on ${bg}`).toBeGreaterThanOrEqual(4.5)
    // The accent also colors small text (the open sentence's number), so it needs text contrast.
    expect(contrast(p.accent, p[bg]), `accent on ${bg}`).toBeGreaterThanOrEqual(4.5)
    expect(contrast(p.border, p[bg]), `border on ${bg}`).toBeGreaterThanOrEqual(3)
    expect(contrast(p.focus, p[bg]), `focus on ${bg}`).toBeGreaterThanOrEqual(3)
  }
  expect(contrast(p['accent-text'], p.accent), 'accent text').toBeGreaterThanOrEqual(4.5)
  expect(contrast(p.text, p['reader-bg']), 'text on reader').toBeGreaterThanOrEqual(4.5)
})

test.each(['light', 'dark'] as const)('kind colors read as text in the %s theme', (theme) => {
  const p = palette(theme)
  for (const kind of ['word', 'grammar', 'sfx', 'name']) {
    for (const bg of ['surface', 'surface-2']) {
      expect(contrast(p[`kind-${kind}`], p[bg]), `${kind} on ${bg}`).toBeGreaterThanOrEqual(4.5)
    }
  }
})
