import { ArrowDown, ArrowUp, GripVertical, LayoutPanelLeft, Palette, Pencil, Plus, Shirt, Type as TypeIcon } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { api } from '../lib/api'
import { authClient, authErrorMessage, getAccessToken } from '../lib/auth'
import { toDateString } from '../lib/dates'
import { downloadJson } from '../lib/download'
import { errorMessage } from '../lib/http'
import { documents } from '../editor/pageDocument'
import { emptyOutbox } from '../offline/outbox'
import { confirm, toast, toastError } from '../state/feedback'
import { signOut } from '../state/session'
import { MAX_MODES } from '../lib/modes'
import { openDialog } from '../state/ui'
import { actions, loadWorkspace, refresh, useWorkspace } from '../state/workspace'
import { Button, IconButton } from '../ui/Button'
import { Field } from '../ui/Field'
import { LookPicker } from '../ui/LookPicker'
import { Sign } from '../ui/Mode'
import { moved, useDragLift } from '../ui/motion'
import { useAction } from '../ui/useAction'
import './settings.css'

type AuthProblem = { error?: { code?: string; message?: string; status?: number } | null }
/** Turns a sign-in service answer into an exception with plain wording. */
async function auth(work: Promise<unknown>, wording?: { invalid: string }) {
  let result: AuthProblem
  try { result = (await work) as AuthProblem } catch (err) { result = { error: err as AuthProblem['error'] } }
  if (result.error) throw new PlainError(authErrorMessage(result.error, wording))
}
class PlainError extends Error {}

function useForm() {
  const action = useAction()
  const run = async (work: () => Promise<unknown>) => {
    let plain: string | null = null
    const ok = await action.run(async () => {
      try { await work() } catch (err) { if (err instanceof PlainError) plain = err.message; throw err }
    })
    if (plain) action.setError(plain)
    return ok
  }
  return { ...action, run }
}

export default function SettingsScreen() {
  return (
    <div className="screen settings">
      <header className="screen-head"><h1>Settings</h1></header>
      <Section title="Theme" about="Kept on this device.">
        <LookPicker />
        <div className="row">
          <Button icon={<Palette aria-hidden />} onClick={() => openDialog({ type: 'look', part: 'colour' })}>Colours</Button>
          <Button icon={<TypeIcon aria-hidden />} onClick={() => openDialog({ type: 'look', part: 'type' })}>Fonts and size</Button>
          <Button icon={<LayoutPanelLeft aria-hidden />} onClick={() => openDialog({ type: 'look', part: 'layout' })}>Bar, corners and movement</Button>
          <Button icon={<Shirt aria-hidden />} onClick={() => openDialog({ type: 'look', part: 'saved' })}>Saved looks</Button>
        </div>
      </Section>
      <Modes />
      <Preferences />
      <Account />
      <Password />
      <Data />
    </div>
  )
}

const Section = ({ title, about, children }: { title: string; about?: string; children: React.ReactNode }) => (
  <section className="setting"><div><h2>{title}</h2>{about && <p>{about}</p>}</div><div className="setting-body">{children}</div></section>
)
const Problem = ({ message }: { message: string | null }) => (message ? <p className="form-error" role="alert">{message}</p> : null)

function Account() {
  const { user } = useWorkspace()
  const [name, setName] = useState(user.name)
  const { busy, error, run } = useForm()
  const save = () => run(async () => {
    await auth(authClient.updateUser({ name: name.trim() }))
    actions.setUser({ ...user, name: name.trim() })
    toast('Name saved')
  })
  return (
    <Section title="Account">
      <form className="inline-form" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <Field label="Name"><input required value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoComplete="name" /></Field>
        <Button type="submit" busy={busy} disabled={!name.trim() || name.trim() === user.name}>Save</Button>
      </form>
      <Problem message={error} />
      <div className="setting-line"><div><strong>Email</strong><p>{user.email}{user.emailVerified ? ', confirmed' : ', not confirmed'}</p></div></div>
      {!user.emailVerified && <VerifyEmail />}
      <div><Button onClick={() => void signOut()}>Sign out</Button></div>
    </Section>
  )
}

function VerifyEmail() {
  const { user } = useWorkspace()
  const [sent, setSent] = useState(false)
  const [code, setCode] = useState('')
  const { busy, error, run } = useForm()
  const send = () => run(async () => {
    await auth(authClient.emailOtp.sendVerificationOtp({ email: user.email, type: 'email-verification' }))
    setSent(true)
  })
  const verify = () => run(async () => {
    await auth(authClient.emailOtp.verifyEmail({ email: user.email, otp: code.trim() }))
    // The token carries the confirmation, so fetch a new one before asking for shared pages.
    await getAccessToken(true).catch(() => null)
    actions.setUser({ ...user, emailVerified: true })
    await refresh('shared')
    toast('Email confirmed')
  })
  return (
    <div className="verify">
      <p>Confirm your address so friends can share pages with you, and so you can get back in if you forget your password.</p>
      {sent ? (
        <form className="inline-form" onSubmit={(e) => { e.preventDefault(); void verify() }}>
          <Field label="Code from the email" hint="It works for five minutes."><input required value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={10} autoFocus /></Field>
          <Button type="submit" variant="primary" busy={busy}>Confirm</Button>
          <Button variant="ghost" disabled={busy} onClick={() => void send()}>Send again</Button>
        </form>
      ) : <Button busy={busy} onClick={() => void send()}>Email me a code</Button>}
      <Problem message={error} />
    </div>
  )
}

function Password() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const { busy, error, setError, run } = useForm()
  const save = async () => {
    if (next.length < 8) return setError('Use at least 8 characters.')
    if (next !== again) return setError('The two new passwords don’t match.')
    const ok = await run(async () => {
      await auth(authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: true }), { invalid: 'Your current password isn’t right.' })
      await getAccessToken(true).catch(() => null)
    })
    if (!ok) return
    setCurrent('')
    setNext('')
    setAgain('')
    toast('Password changed. Other devices are signed out.')
  }
  return (
    <Section title="Password" about="Changing it signs you out on your other devices within 15 minutes.">
      <form className="form" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <Field label="Current password"><input type="password" required value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" /></Field>
        <div className="form-row">
          <Field label="New password" hint="At least 8 characters."><input type="password" required maxLength={128} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" /></Field>
          <Field label="Repeat new password"><input type="password" required maxLength={128} value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" /></Field>
        </div>
        <Problem message={error} />
        <div><Button type="submit" busy={busy}>Change password</Button></div>
      </form>
    </Section>
  )
}

function Modes() {
  const { modes } = useWorkspace()
  const list = useRef<HTMLUListElement>(null)
  const move = (from: number, to: number) => void actions.orderModes(moved(modes, from, to))
  const lift = useDragLift(list, move)
  return (
    <Section title="Modes" about="One for each part of your life. Each keeps its own pages, tasks and home screen.">
      <ul className="sort-list mode-list" ref={list}>
        {modes.map((m, i) => (
          <li key={m.name} data-key={m.name}>
            <span className="grip" aria-hidden title="Drag to move" onPointerDown={lift}><GripVertical /></span>
            <Sign tone={m.tone} symbol={m.symbol} /><strong className="truncate">{m.name}</strong>
            <IconButton size="small" label={`Edit ${m.name}`} icon={<Pencil />} onClick={() => openDialog({ type: 'mode', mode: m.name })} />
            <IconButton size="small" label={`Move ${m.name} up`} icon={<ArrowUp />} disabled={i === 0} onClick={() => move(i, i - 1)} />
            <IconButton size="small" label={`Move ${m.name} down`} icon={<ArrowDown />} disabled={i === modes.length - 1} onClick={() => move(i, i + 1)} />
          </li>
        ))}
      </ul>
      <div><Button icon={<Plus aria-hidden />} disabled={modes.length >= MAX_MODES} onClick={() => openDialog({ type: 'mode' })}>New mode</Button></div>
    </Section>
  )
}

function Preferences() {
  const { workspace, settings } = useWorkspace()
  const [name, setName] = useState(workspace.name)
  const { busy, error, run } = useForm()
  const zones = useMemo(() => {
    const all = Intl.supportedValuesOf('timeZone')
    const now = workspace.timezone ?? 'UTC'
    return all.includes(now) ? all : [now, ...all]
  }, [workspace.timezone])
  const saveName = () => run(async () => {
    await actions.updateWorkspace({ name: name.trim() })
    toast('Workspace renamed')
  })
  const saveZone = (timezone: string) => void run(async () => {
    await actions.updateWorkspace({ timezone })
    toast('Time zone saved')
  })
  const resetHome = async () => {
    const mode = settings.active_mode
    if (await confirm({ title: `Reset your ${mode} home?`, body: 'It goes back to the standard layout. Your pages, tasks and deadlines stay, and other modes don’t change.', action: 'Reset' })) await actions.resetInterface('dashboard', mode)
  }
  return (
    <Section title="Workspace">
      <form className="inline-form" onSubmit={(e) => { e.preventDefault(); void saveName() }}>
        <Field label="Workspace name"><input required value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoComplete="off" /></Field>
        <Button type="submit" busy={busy} disabled={!name.trim() || name.trim() === workspace.name}>Save</Button>
      </form>
      <Field label="Time zone" hint="Used for due dates and scheduled recipes.">
        <select value={workspace.timezone ?? 'UTC'} onChange={(e) => saveZone(e.target.value)}>{zones.map((z) => <option key={z} value={z}>{z.replaceAll('_', ' ')}</option>)}</select>
      </Field>
      <Problem message={error} />
      <div className="row">
        <Button onClick={() => openDialog({ type: 'sidebar' })}>Change what’s in the bar</Button>
        <Button onClick={() => void resetHome()}>Reset {settings.active_mode} home</Button>
        {settings.can_undo && <Button variant="ghost" onClick={() => void actions.undoInterface()}>Undo last reset</Button>}
      </div>
    </Section>
  )
}

function Data() {
  const { workspace } = useWorkspace()
  const [busy, setBusy] = useState<'export' | 'delete' | null>(null)
  const exportAll = async () => {
    setBusy('export')
    try {
      await documents.flushAll()
      downloadJson(`${workspace.name} ${toDateString(new Date())}`, await api.workspace.export())
    } catch (err) {
      toastError(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }
  const remove = async () => {
    const yes = await confirm({
      title: 'Delete everything in this workspace?', danger: true, action: 'Delete everything', typeToConfirm: workspace.name,
      body: 'All pages, history, tasks, deadlines, recipes and modes will be removed for good. Your sign-in account stays, with an empty workspace.',
    })
    if (!yes) return
    setBusy('delete')
    try {
      await api.workspace.remove(workspace.name)
      documents.discardAll()
      await emptyOutbox()
      await loadWorkspace()
      toast('Your workspace is empty')
    } catch (err) {
      toastError(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }
  return (
    <Section title="Your data">
      <div className="setting-line"><div><strong>Download a copy</strong><p>Everything in your workspace, as one JSON file.</p></div><Button busy={busy === 'export'} onClick={() => void exportAll()}>Download</Button></div>
      <div className="setting-line"><div><strong>Delete workspace data</strong><p>Removes your content for good. Download a copy first.</p></div><Button busy={busy === 'delete'} className="is-danger" onClick={() => void remove()}>Delete data</Button></div>
    </Section>
  )
}
