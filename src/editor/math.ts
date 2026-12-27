/** Formulas arrive as LaTeX. Orbyt keeps plain text, so they become the nearest thing a person would type: H₂O, x² + 1, (a + b)/2. */

const SUPER: Record<string, string> = Object.fromEntries([...'0123456789+-=()aebcdfghijklmnoprstuvwxyzT'].map((c, i) => [c, [...'⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ᵃᵉᵇᶜᵈᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻᵀ'][i]]))
const SUB: Record<string, string> = Object.fromEntries([...'0123456789+-=()aehijklmnoprstuvx'].map((c, i) => [c, [...'₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ'][i]]))

const NAMES: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  times: ' × ', cdot: ' · ', div: ' ÷ ', pm: ' ± ', mp: ' ∓ ', ast: '∗', leq: ' ≤ ', le: ' ≤ ', geq: ' ≥ ', ge: ' ≥ ', neq: ' ≠ ', ne: ' ≠ ', approx: ' ≈ ', equiv: ' ≡ ', sim: ' ~ ', propto: ' ∝ ', ll: ' ≪ ', gg: ' ≫ ',
  to: ' → ', rightarrow: ' → ', longrightarrow: ' → ', leftarrow: ' ← ', leftrightarrow: ' ↔ ', rightleftharpoons: ' ⇌ ', Rightarrow: ' ⇒ ', implies: ' ⇒ ', Leftrightarrow: ' ⇔ ', iff: ' ⇔ ', mapsto: ' ↦ ', uparrow: '↑', downarrow: '↓',
  in: ' ∈ ', notin: ' ∉ ', subset: ' ⊂ ', subseteq: ' ⊆ ', cup: ' ∪ ', cap: ' ∩ ', emptyset: '∅', forall: '∀', exists: '∃', neg: '¬', land: ' ∧ ', lor: ' ∨ ', wedge: ' ∧ ', vee: ' ∨ ', therefore: '∴ ', because: '∵ ',
  sum: '∑', prod: '∏', int: '∫', oint: '∮', partial: '∂', nabla: '∇', infty: '∞', degree: '°', circ: '°', angle: '∠', perp: ' ⊥ ', parallel: ' ∥ ', hbar: 'ℏ', ell: 'ℓ', prime: '′', dots: '…', ldots: '…', cdots: '⋯', langle: '⟨', rangle: '⟩', mid: ' | ', vert: '|', lvert: '|', rvert: '|',
  quad: '  ', qquad: '  ',
}
/** Commands that only change how their contents look. */
const STYLES = new Set(['text', 'textbf', 'textit', 'textrm', 'mathrm', 'mathbf', 'mathit', 'mathsf', 'mathcal', 'mathbb', 'boldsymbol', 'operatorname', 'ce', 'boxed', 'overline', 'underline', 'vec', 'hat', 'bar', 'tilde', 'dot', 'left', 'right', 'big', 'Big', 'bigg', 'Bigg', 'displaystyle', 'textstyle', 'limits', 'nolimits'])
const ACCENTS: Record<string, string> = { vec: '\u20D7', hat: '\u0302', bar: '\u0304', overline: '\u0304', tilde: '\u0303', dot: '\u0307' }

const script = (text: string, table: Record<string, string>, sign: string) => {
  const t = text.replace(/\s+/g, '').replace(/−/g, '-')
  if (t === '°' || t === '′') return t
  if (t && [...t].every((c) => table[c])) return [...t].map((c) => table[c]).join('')
  return [...t].length > 1 ? `${sign}(${text.trim()})` : `${sign}${t}`
}
/** Something short needs no brackets around it in a fraction. */
const side = (t: string) => (/^[\p{L}\p{N}₀-₉⁰-⁹²³¹.…∞]+$/u.test(t) ? t : `(${t})`)

export function readableMath(tex: string): string {
  let i = 0
  /** Reads what follows: a group in braces, one command, or one character. */
  const part = (): string => {
    while (tex[i] === ' ') i++
    if (tex[i] === '{') {
      i++
      const inside = until('}')
      i++
      return inside
    }
    if (tex[i] === '\\') return command()
    return tex[i++] ?? ''
  }
  const until = (end: string): string => {
    let out = ''
    while (i < tex.length && tex[i] !== end) {
      const c = tex[i]
      if (c === '\\') out += command()
      else if (c === '{') out += part()
      else if (c === '^') { i++; out += script(part(), SUPER, '^') }
      else if (c === '_') { i++; out += script(part(), SUB, '_') }
      else if (c === '}') i++
      else { i++; out += c === '&' ? ' ' : c === '~' ? ' ' : /[=<>]/.test(c) ? ` ${c} ` : c }
    }
    return out
  }
  const command = (): string => {
    const name = /^\\([A-Za-z]+|.)/.exec(tex.slice(i))?.[1] ?? ''
    i += name.length + 1
    if (name === 'frac' || name === 'dfrac' || name === 'tfrac') { const top = part().trim(); const below = part().trim(); return `${side(top)}/${side(below)}` }
    if (name === 'sqrt') {
      let root = '√'
      if (tex[i] === '[') { i++; const n = until(']'); i++; root = n.trim() === '3' ? '∛' : `${script(n, SUPER, '')}√` }
      const inside = part().trim()
      return root + side(inside)
    }
    if (name === 'xrightarrow' || name === 'xleftarrow') { const over = part().trim(); return name === 'xrightarrow' ? ` —${over}→ ` : ` ←${over}— ` }
    if (name === 'binom') { const n = part(); return `C(${n}, ${part()})` }
    if (name === 'begin' || name === 'end') { part(); return ' ' }
    if (name === '\\') return '; '
    if (STYLES.has(name)) {
      if (/^(left|right|[bB]igg?)$/.test(name)) { if (tex[i] === '.') i++; return '' }
      if (tex[i] !== '{') return ''
      if (name.startsWith('text')) { const end = tex.indexOf('}', i); const words = tex.slice(i + 1, end < 0 ? undefined : end); i = end < 0 ? tex.length : end + 1; return words }
      const inside = part()
      return ACCENTS[name] && [...inside].length === 1 ? inside + ACCENTS[name] : inside
    }
    if (NAMES[name] !== undefined) {
      // The space after a command only ends its name.
      if (tex[i] === ' ' && !NAMES[name].endsWith(' ')) i++
      return NAMES[name]
    }
    // Spacing such as \, and signs written with a stroke such as \%.
    return name.length === 1 ? (/[,;:! ]/.test(name) ? (name === '!' ? '' : ' ') : name) : `${name} `
  }
  return until('\u0000').replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')').trim()
}
