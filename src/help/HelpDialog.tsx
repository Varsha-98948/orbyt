import { Compass, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { MOD, commands, shortcutLabel } from '../lib/commands'
import { tourStore } from '../state/ui'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Segments } from '../ui/Field'
import { Steps } from './GettingStarted'
import { TOPICS, WRITING_KEYS } from './topics'
import './help.css'

/** How to do things, found by searching, with a button that goes and does them. */
export default function HelpDialog({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState('')
  const [part, setPart] = useState<'guide' | 'keys'>('guide')
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const found = TOPICS.filter((t) => { const all = `${t.title} ${t.group} ${t.more ?? ''} ${t.text.join(' ')}`.toLowerCase(); return words.every((w) => all.includes(w)) })
  const go = (run: () => void) => { onClose(); run() }
  const groups = [...new Set(found.map((t) => t.group))]
  return (
    <Dialog wide lightDismiss className="help" title="Help" onClose={onClose}
      footer={<><span className="push muted help-foot">Press <kbd>?</kbd> to come back here.</span><Button variant="primary" icon={<Compass aria-hidden />} onClick={() => go(() => tourStore.set(0))}>Take the tour</Button></>}
    >
      <div className="help-top">
        <Segments label="Part of help" value={part} onChange={setPart} options={[{ value: 'guide', label: 'How to' }, { value: 'keys', label: 'Shortcuts' }]} />
        {part === 'guide' && <div className="filter-text"><Search aria-hidden /><input className="input" type="search" aria-label="Search help" placeholder="What do you want to do?" value={text} onChange={(e) => setText(e.target.value)} data-autofocus /></div>}
      </div>
      {part === 'keys' ? <Keys /> : (
        <>
          <p className="visually-hidden" role="status">{words.length ? `${found.length} answers` : ''}</p>
          {!words.length && <section className="help-group"><h3>First steps</h3><Steps onGo={onClose} /></section>}
          {groups.map((g) => (
            <section key={g} className="help-group">
              <h3>{g}</h3>
              {found.filter((t) => t.group === g).map((t) => (
                <details key={t.title} open={words.length > 0 && found.length < 4 ? true : undefined}>
                  <summary>{t.title}</summary>
                  <div>{t.text.map((line) => <p key={line}>{line}</p>)}{t.show && <Button size="small" onClick={() => go(t.show!.run)}>{t.show.label}</Button>}</div>
                </details>
              ))}
            </section>
          ))}
          {!found.length && <p className="muted help-none">Nothing about that yet. Try another word, or ask for it in Search.</p>}
        </>
      )}
    </Dialog>
  )
}

function Keys() {
  const app = useMemo(() => [['Search and commands', [MOD, 'K']] as [string, string[]], ['Help', ['?']] as [string, string[]], ...commands().flatMap((c): [string, string[]][] => { const keys = shortcutLabel(c); return keys ? [[c.label, keys]] : [] })], [])
  const list = (title: string, keys: [string, string[]][]) => (
    <section className="help-group">
      <h3>{title}</h3>
      <dl className="keys-list">{keys.map(([label, ks]) => <div key={label}><dt>{label}</dt><dd>{ks.map((k) => <kbd key={k}>{k === 'Ctrl' ? MOD : k}</kbd>)}</dd></div>)}</dl>
    </section>
  )
  return <>{list('Anywhere', app)}{list('While writing', WRITING_KEYS)}</>
}
