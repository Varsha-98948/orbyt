import { describe, expect, it } from 'vitest'
import { contrast, isDark } from '../../src/lib/color'
import { cleanStyle, deriveColours } from '../../src/state/style'

const BASE = {
  dark: { '--w-bg': '#0d0d0f', '--w-surface': '#141417', '--w-raised': '#1b1b1f', '--w-sunken': '#101012', '--w-text': '#f4f1ea', '--w-accent': '#e6cf9f', '--f-bg': '#060607', '--f-surface': '#0c0c0e', '--f-raised': '#17171a', '--f-text': '#f4f1ea', '--f-accent': '#e6cf9f' },
  light: { '--w-bg': '#ffffff', '--w-surface': '#ffffff', '--w-raised': '#ffffff', '--w-sunken': '#f4f4f2', '--w-text': '#171717', '--w-accent': '#3640c4', '--f-bg': '#efefec', '--f-surface': '#f6f6f4', '--f-raised': '#ffffff', '--f-text': '#171717', '--f-accent': '#3640c4' },
}
// Easy ones, awkward ones in the middle, and ones that cannot be read on each other.
const COLOURS = ['#000000', '#ffffff', '#808080', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff5c8a', '#7a7a30', '#123456', '#c0ffee']

describe('any colour someone picks', () => {
  for (const theme of ['dark', 'light'] as const) {
    it(`stays readable in the ${theme}`, () => {
      const poor: string[] = []
      for (const paper of COLOURS) for (const accent of COLOURS) for (const more of [{}, { ink: '#808080' }, { ink: paper }, { frame: accent }, { frame: '#808080' }]) {
        const { ink = '', frame = '' } = more as { ink?: string; frame?: string }
        const c: Record<string, string> = { ...BASE[theme], ...deriveColours({ paper, accent, ...more }, theme, BASE[theme]) }
        const need = (text: string, on: string, least: number) => { const has = contrast(c[text], c[on]); if (has < least) poor.push(`${paper} ${accent} ${ink}${frame}: ${text} on ${on} ${has.toFixed(2)}`) }
        for (const on of ['--w-bg', '--w-surface', '--w-raised', '--w-sunken']) for (const text of ['--w-text', '--w-muted', '--w-accent']) need(text, on, 4.5)
        for (const on of ['--f-bg', '--f-surface', '--f-raised']) for (const text of ['--f-text', '--f-muted', '--f-accent']) need(text, on, 4.5)
        need('--w-on-accent', '--w-accent', 4.5)
        need('--w-on-solid', '--w-solid', 4.5)
        expect(isDark(c['--w-bg'])).toBe(theme === 'dark')
      }
      expect(poor.join('\n')).toBe('')
    })
  }

  it('is left out when it is not a colour, and so is anything unknown', () => {
    expect(cleanStyle({ accent: '#ff5c8a', paper: 'url(https://example.com)', ink: 'red', bar: 'left', scene: 'huge', other: 1 })).toEqual({ accent: '#ff5c8a', bar: 'left' })
    expect(cleanStyle('nonsense')).toEqual({})
  })
})
