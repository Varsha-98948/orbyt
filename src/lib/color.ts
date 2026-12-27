/* Colours people pick can be anything. This keeps what is drawn with them readable. */

export type Rgb = [number, number, number]
export const isHex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
export const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
const toHex = (rgb: number[]) => `#${rgb.map((c) => Math.round(Math.max(0, Math.min(255, c))).toString(16).padStart(2, '0')).join('')}`
const linear = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)
const gamma = (c: number) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.max(0, c) ** (1 / 2.4) - 0.055)

export const luminance = (hex: string) => { const [r, g, b] = toRgb(hex).map(linear); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
/** Whether white reads better on it than black. */
export const isDark = (hex: string) => luminance(hex) < 0.179

type Lab = [number, number, number]
function toLab(hex: string): Lab {
  const [r, g, b] = toRgb(hex).map(linear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
function fromLab([L, a, b]: Lab) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(gamma)
}
/** The same colour at another lightness, with as much of its strength as a screen can show there. */
export function withLight(hex: string, light: number): string {
  const [, a, b] = toLab(hex)
  for (let k = 1; k > 0; k -= 0.05) {
    const rgb = fromLab([light, a * k, b * k])
    if (rgb.every((c) => c >= -0.5 && c <= 255.5)) return toHex(rgb)
  }
  return toHex(fromLab([light, 0, 0]))
}
export const lightOf = (hex: string) => toLab(hex)[0]
/** `share` of the second colour in the first. */
export function mix(a: string, b: string, share: number): string {
  const [x, y] = [toLab(a), toLab(b)]
  return toHex(fromLab(x.map((v, i) => v + (y[i] - v) * share) as Lab))
}
/** The nearest shade of a colour that can be read on everything it is put on. */
export function readable(hex: string, on: string | string[], least = 4.5): string {
  const backs = [on].flat()
  const passes = (c: string) => backs.every((b) => contrast(c, b) >= least)
  if (passes(hex)) return hex
  const up = isDark(backs[0])
  const from = lightOf(hex)
  for (let step = 1; step <= 50; step++) {
    const light = from + (up ? step : -step) * 0.02
    if (light <= 0 || light >= 1) break
    const next = withLight(hex, light)
    if (passes(next)) return next
  }
  return up ? '#ffffff' : '#000000'
}
/** Black or white, whichever reads better, with a hint of the colour underneath. */
export const inkFor = (hex: string) => {
  const plain = contrast('#ffffff', hex) >= contrast('#000000', hex) ? '#ffffff' : '#000000'
  const tinted = mix(plain, hex, 0.08)
  return contrast(tinted, hex) >= 4.6 ? tinted : plain
}
/** Moves a background away from the middle until text can stand out on it. `like` says which way its text goes. */
export function legible(hex: string, like = hex, least = 5.4): string {
  const ink = isDark(like) ? '#ffffff' : '#000000'
  for (let i = 0; i < 30 && contrast(ink, hex) < least; i++) hex = mix(hex, isDark(like) ? '#000000' : '#ffffff', 0.08)
  return hex
}
/** The same colour by the other light: a pale one becomes a deep one, and the other way round. */
export const byOtherLight = (hex: string) => withLight(hex, Math.max(0.16, Math.min(0.975, 1.13 - lightOf(hex))))
