import { Dialog } from '../ui/Dialog'
import { Studio, StudioTools } from '../ui/Studio'

/** Stands to the side, so the app shows every change as it is made. */
export default function LookDialog({ onClose, part }: { onClose: () => void; part?: 'theme' | 'colour' | 'type' | 'layout' | 'saved' }) {
  return <Dialog className="dialog-side" lightDismiss title="Make it yours" onClose={onClose} footer={<StudioTools />}><Studio start={part} /></Dialog>
}
