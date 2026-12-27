import { toast, toastError } from '../state/feedback'

export async function copy(text: string, message: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast(message)
  } catch {
    toastError('The browser didn’t allow copying. Select the address and copy it yourself.')
  }
}
