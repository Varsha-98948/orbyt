import { memo } from 'react'
import { shadeCode } from './highlight'

/** Code in its colours. The characters are exactly the ones that are stored. */
export const CodeText = memo(function CodeText({ code, language = 'plain' }: { code: string; language?: string }) {
  return shadeCode(code, language).map(([shade, text], i) => (shade ? <span key={i} className={`shade-${shade}`}>{text}</span> : text))
})
