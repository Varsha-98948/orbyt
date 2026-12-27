import { plainText } from '../editor/inline'

/** The start of a page as someone would read it, without the signs for bold words and links to pages. */
export const glance = (content: string) => plainText(content.replace(/\[\[([^\]\n]+)\]\]/g, '$1')) || 'Empty page'
