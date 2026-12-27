import { Dialog } from '../ui/Dialog'
import { LookPicker } from '../ui/LookPicker'

export default function LookDialog({ onClose }: { onClose: () => void }) {
  return <Dialog wide lightDismiss title="Themes" description="Each one works in dark and light, and takes its colours from the mode you are in." onClose={onClose}><LookPicker /></Dialog>
}
