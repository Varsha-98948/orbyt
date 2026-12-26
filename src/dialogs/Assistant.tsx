import { ArrowUp, Mic, Square, Volume2, VolumeX } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { runCommand } from '../lib/commands'
import { errorMessage } from '../lib/http'
import { currentRoute, navigate } from '../lib/router'
import type { Interpretation, Mode } from '../lib/types'
import { dialogStore, openDialog } from '../state/ui'
import { actions, workspaceStore } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { openRunResult } from './RunResult'

interface Line { from: 'you' | 'orbyt'; text: string; error?: boolean }

interface Recognition {
  lang: string
  interimResults: boolean
  start: () => void
  abort: () => void
  stop: () => void
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
}
const speech = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }
const Recognizer = speech.SpeechRecognition ?? speech.webkitSpeechRecognition

const EXAMPLES = ['Create a page called Sprint planning', 'Add a deadline Launch on Friday', 'Find notes about budget', 'Switch to Study']
const TTS_KEY = 'orbyt_tts_enabled'
const readTts = () => {
  try { return localStorage.getItem(TTS_KEY) === 'true' } catch { return false }
}

/** Type or say what to do. Commands are matched to the app's own actions; nothing leaves Orbyt except speech, which the browser handles. */
export default function Assistant({ onClose, prompt, listen }: { onClose: () => void; prompt?: string; listen?: boolean }) {
  const [text, setText] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Interpretation | null>(null)
  /** The question being answered, and the command it belongs to. */
  const [asking, setAsking] = useState<Interpretation | null>(null)
  const [listening, setListening] = useState(false)
  const [aloud, setAloud] = useState(readTts)
  const recognizer = useRef<Recognition | null>(null)
  const log = useRef<HTMLDivElement>(null)

  const say = useCallback((line: string, error = false) => {
    setLines((all) => [...all, { from: 'orbyt', text: line, error }])
    if (readTts() && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(line))
    }
  }, [])

  const perform = async (command: Interpretation) => {
    const p = command.parameters
    const { pages, deadlines, settings } = workspaceStore.get()
    switch (command.intent) {
      case 'create_page':
        await actions.createPage({ title: p.title, mode: p.mode as Mode })
        return onClose()
      case 'create_deadline':
        await actions.saveDeadline({ title: p.title, due_date: p.due_date, mode: p.mode as Mode })
        return say(`Added “${p.title}”.`)
      case 'add_task': {
        const route = currentRoute()
        const open = route.name === 'page' && pages.find((x) => x.id === route.id)
        const target = open || pages.find((x) => x.mode === settings.active_mode && x.title === 'Tasks')
        if (target) await actions.addTask(target.id, p.content)
        else await actions.createPage({ title: 'Tasks', icon: '🎯', mode: settings.active_mode, initialBlocks: [{ type: 'checklist', content: p.content, properties: { checked: false } }] }, { open: false })
        return say(`Added “${p.content}” to “${target ? target.title : 'Tasks'}”.`)
      }
      case 'switch_mode':
        await actions.setMode(p.mode as Mode)
        return say(`You’re in ${p.mode}.`)
      case 'search_content':
        return openDialog({ type: 'palette', query: p.query })
      case 'run_recipe':
        return openRunResult(p.recipe_name, await actions.runRecipe({ id: command.recipeId!, name: p.recipe_name }))
      case 'apply_blueprint':
        return openDialog({ type: 'apply-blueprint', blueprintId: command.blueprintId })
      case 'delete_page': {
        const page = pages.find((x) => x.id === command.pageId)
        if (page && (await actions.trashPage(page))) return onClose()
        return say('That page is no longer there.', true)
      }
      case 'delete_deadline': {
        const deadline = deadlines.find((d) => d.id === command.deadlineId)
        if (!deadline) return say('That deadline is no longer there.', true)
        await actions.deleteDeadline(deadline)
        return onClose()
      }
      case 'open_blueprints':
        navigate('/blueprints/saved')
        return onClose()
      default: {
        const before = dialogStore.get()
        if (!runCommand(command.actionId ?? '')) return say('Open a page first, then ask again.', true)
        if (dialogStore.get() === before) onClose()
      }
    }
  }

  const attempt = async (work: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await work()
    } catch (err) {
      say(errorMessage(err), true)
    } finally {
      setBusy(false)
    }
  }

  const send = (raw: string) => {
    const said = raw.trim()
    if (!said || busy) return
    setText('')
    setPending(null)
    setLines((all) => [...all, { from: 'you', text: said }])
    const command = asking ? complete(asking, said) : said
    setAsking(null)
    void attempt(async () => {
      const result = await api.interpret(command, workspaceStore.get().settings.active_mode)
      say(result.interpretedText + (result.clarificationNeeded || result.interpretedText.endsWith('.') ? '' : result.requiresConfirmation ? '?' : '…'))
      if (result.clarificationNeeded) return setAsking(result)
      // Applying a blueprint has its own preview, which is the confirmation.
      if (result.requiresConfirmation && result.intent !== 'apply_blueprint') return setPending(result)
      await perform(result)
    })
  }

  const startListening = useCallback(() => {
    if (!Recognizer) return
    recognizer.current?.abort()
    const r = new Recognizer()
    recognizer.current = r
    r.lang = navigator.language || 'en-US'
    r.interimResults = true
    r.onresult = (e) => {
      const result = e.results[e.results.length - 1]
      setText(result[0].transcript)
    }
    r.onerror = (e) => {
      if (e.error === 'aborted') return
      say(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'Allow the microphone for this site to speak to Orbyt.' : e.error === 'no-speech' ? 'I didn’t hear anything. Try again, or type instead.' : 'Voice isn’t working right now. You can type instead.', true)
    }
    r.onend = () => setListening(false)
    try {
      r.start()
      setListening(true)
    } catch {
      setListening(false)
    }
  }, [say])

  const started = useRef(false)
  useEffect(() => {
    if (!started.current) {
      started.current = true
      if (prompt) send(prompt)
      else if (listen) {
        if (Recognizer) startListening()
        else say('This browser can’t listen. You can type instead.', true)
      }
    }
    return () => {
      recognizer.current?.abort()
      if ('speechSynthesis' in window) window.speechSynthesis.cancel()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { log.current?.lastElementChild?.scrollIntoView({ block: 'nearest' }) }, [lines, pending])

  const toggleAloud = () => {
    setAloud(!aloud)
    if (aloud && 'speechSynthesis' in window) window.speechSynthesis.cancel()
    try { localStorage.setItem(TTS_KEY, String(!aloud)) } catch { /* Lasts for this visit. */ }
  }

  return (
    <Dialog lightDismiss title="Ask Orbyt" description="Say what you want done, in your own words." onClose={onClose} onSubmit={() => send(text)} className="assistant">
      {lines.length === 0 ? (
        <ul className="examples" aria-label="Examples">
          {EXAMPLES.map((e) => <li key={e}><button type="button" onClick={() => send(e)}>{e}</button></li>)}
        </ul>
      ) : (
        <div ref={log} className="talk" role="log" aria-label="Conversation">
          {lines.map((l, i) => <p key={i} className={`talk-${l.from}${l.error ? ' is-error' : ''}`}><span className="visually-hidden">{l.from === 'you' ? 'You: ' : 'Orbyt: '}</span>{l.text}</p>)}
          {pending && (
            <div className="row">
              <Button size="small" variant={pending.destructive ? 'danger' : 'primary'} onClick={() => { const c = pending; setPending(null); void attempt(() => perform(c)) }}>{pending.destructive ? 'Yes, delete' : 'Yes, go ahead'}</Button>
              <Button size="small" onClick={() => { setPending(null); say('Nothing was changed.') }}>Cancel</Button>
            </div>
          )}
        </div>
      )}
      <div className="ask-field">
        <input
          className="input" aria-label="What should Orbyt do?" placeholder={listening ? 'Listening…' : asking ? 'Your answer' : 'For example: add a task to call Sam'} value={text}
          onChange={(e) => setText(e.target.value)} maxLength={500} autoComplete="off" data-autofocus
        />
        {Recognizer && <IconButton variant="secondary" label={listening ? 'Stop listening' : 'Speak'} aria-pressed={listening} icon={listening ? <Square /> : <Mic />} onClick={() => (listening ? recognizer.current?.stop() : startListening())} />}
        <IconButton type="submit" variant="primary" label="Send" icon={<ArrowUp />} disabled={busy || !text.trim()} />
      </div>
      <div className="ask-options">
        <Button size="small" variant="ghost" aria-pressed={aloud} icon={aloud ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />} onClick={toggleAloud}>{aloud ? 'Reads answers aloud' : 'Read answers aloud'}</Button>
      </div>
    </Dialog>
  )
}

/** Puts an answer back into the command that prompted the question. */
function complete(question: Interpretation, answer: string): string {
  const p = question.parameters
  const mode = p.mode ? ` in ${p.mode} mode` : ''
  switch (question.intent) {
    case 'create_page':
      return `Create page "${answer}"${mode}`
    case 'create_deadline':
      return p.title ? `Create deadline "${p.title}" on ${answer.replace(/^(on|by)\s+/i, '')}${mode}` : `Create deadline "${answer}"${p.due_date ? ` on ${p.due_date}` : ''}${mode}`
    case 'add_task':
      return `Add task "${answer}"`
    case 'switch_mode':
      return `Switch to ${answer.replace(/\s+mode$/i, '')}`
    case 'run_recipe':
      return `Run recipe "${answer}"`
    case 'apply_blueprint':
      return `Apply blueprint "${answer}"`
    case 'delete_page':
      return `Delete page "${answer}"`
    case 'delete_deadline':
      return `Delete deadline "${answer}"`
    case 'search_content':
      return `Search for "${answer}"`
    default:
      return answer
  }
}
