/** Colours code just enough to read it: comments, text, numbers and the words a language keeps for itself. */

export type Shade = 'comment' | 'string' | 'number' | 'keyword' | 'name' | ''

const words = (s: string) => new Set(s.split(' '))
const JS = words('as async await break case catch class const continue debugger default delete do else enum export extends false finally for from function if implements import in instanceof interface let new null of private public readonly return satisfies static super switch this throw true try type typeof undefined var void while with yield')
const KEYWORDS: Record<string, Set<string>> = {
  javascript: JS, typescript: JS,
  python: words('and as assert async await break class continue def del elif else except False finally for from global if import in is lambda match None nonlocal not or pass raise return self True try while with yield'),
  sql: words('add all alter and as asc begin between by case check commit constraint create cross default delete desc distinct drop else end exists false foreign from full group having if in index inner insert into is join key left like limit not null offset on or order outer primary references returning right rollback select set table then true union unique update using values view when where with'),
  css: words('important media supports keyframes import from to and not'),
  json: words('true false null'),
  bash: words('case do done elif else esac exit export fi for function if in local return set source then until while'),
}

const COMMENT: Record<string, string> = { javascript: '//.*|/\\*[\\s\\S]*?(?:\\*/|$)', css: '/\\*[\\s\\S]*?(?:\\*/|$)', python: '#.*', bash: '(?<![\\w$])#.*', sql: '--.*|/\\*[\\s\\S]*?(?:\\*/|$)', html: '<!--[\\s\\S]*?(?:-->|$)' }
COMMENT.typescript = COMMENT.javascript
const patterns = new Map<string, RegExp>()
function patternFor(language: string) {
  let p = patterns.get(language)
  if (!p) {
    const parts = [
      `(?<comment>${COMMENT[language] ?? '(?!)'})`,
      `(?<string>${language === 'python' ? '"""[\\s\\S]*?(?:"""|$)|' : ''}"(?:\\\\.|[^"\\\\\\n])*"?|'(?:\\\\.|[^'\\\\\\n])*'?${/script/.test(language) ? '|`(?:\\\\[\\s\\S]|[^`\\\\])*`?' : ''})`,
      language === 'html' ? '(?<name></?[a-zA-Z][\\w-]*|/?>)' : language === 'css' ? '(?<name>--[\\w-]+|[.#@][a-zA-Z][\\w-]*|[a-z-]+(?=\\s*:))' : '(?<name>[A-Za-z_$][\\w$]*(?=\\())',
      '(?<number>(?<![\\w.])\\d[\\d_]*(?:\\.\\d+)?(?:[a-z%]+)?)',
      '(?<word>[A-Za-z_$][\\w$]*)',
    ]
    patterns.set(language, (p = new RegExp(parts.join('|'), 'g')))
  }
  return p
}

/** Colouring stops being worth its time in very long blocks. */
const LONGEST = 20_000

export function shadeCode(code: string, language: string): [Shade, string][] {
  if (!(language in KEYWORDS || language === 'html') || code.length > LONGEST) return [['', code]]
  const known = KEYWORDS[language]
  const out: [Shade, string][] = []
  const push = (shade: Shade, text: string) => {
    const last = out[out.length - 1]
    if (last && last[0] === shade) last[1] += text
    else if (text) out.push([shade, text])
  }
  let at = 0
  for (const m of code.matchAll(patternFor(language))) {
    const g = m.groups!
    push('', code.slice(at, m.index))
    at = m.index + m[0].length
    const isWord = Boolean(known?.has(language === 'sql' ? m[0].toLowerCase() : m[0]))
    // In JSON, the text before a colon is a name.
    const key = g.string && language === 'json' && /^\s*:/.test(code.slice(at, at + 20))
    push(g.comment ? 'comment' : key ? 'name' : g.string ? 'string' : g.number ? 'number' : isWord ? 'keyword' : g.name ? 'name' : '', m[0])
  }
  push('', code.slice(at))
  return out
}
