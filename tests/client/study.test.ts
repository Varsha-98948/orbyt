import { afterEach, describe, expect, it, vi } from 'vitest'
import { askedStore, padStore } from '../../src/study/pad'
import { askAbout, chatUrl, openChat, sameText } from '../../src/study/study'

const open = vi.spyOn(window, 'open').mockReturnValue(null)
const writeText = vi.fn(async (_: string) => {})
Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
afterEach(() => { open.mockClear(); writeText.mockClear(); padStore.set(null); askedStore.set(null) })

describe('asking ChatGPT', () => {
  it('sends the question along and copies it, again when it is the same', () => {
    openChat(' What is osmosis? ')
    openChat(' What is osmosis? ')
    expect(open.mock.calls.map(([url]) => url)).toEqual(Array(2).fill('https://chatgpt.com/?q=What%20is%20osmosis%3F'))
    expect(writeText.mock.calls).toEqual([['What is osmosis?'], ['What is osmosis?']])
  })

  it('never cuts a long question short: it is copied whole and not put in the address', () => {
    const long = 'क्यों? '.repeat(400)
    expect(chatUrl(long)).toBe('https://chatgpt.com/')
    askAbout(long, 'one')
    expect(writeText.mock.calls[0][0]).toContain(long.trim())
    expect(askedStore.get()).toMatchObject({ long: true, about: long.trim() })
  })

  it('takes an open notepad to the page the question came from, and shows the words asked about', () => {
    padStore.set({ pageId: 'one', view: window, floating: false })
    askAbout('Tides', 'two')
    expect(padStore.get()?.pageId).toBe('two')
    expect(askedStore.get()).toMatchObject({ about: 'Tides', long: false })
  })

  it('knows its own question when the clipboard gives it back with other line ends', () => {
    expect([sameText('a\r\nb', 'a\nb'), sameText('a\nb ', 'a\nb'), sameText('a', 'b'), sameText('', null)]).toEqual([true, true, false, false])
  })
})
