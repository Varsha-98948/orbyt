import { ArrowUpRight, CopyPlus, FilePlus2, LogOut, Pencil, Pin, PinOff, Settings2, Trash2, UserRoundPlus } from 'lucide-react'
import type { MouseEvent } from 'react'
import { api } from '../lib/api'
import { errorMessage } from '../lib/http'
import { keepCopy } from '../lib/keep'
import { HOME_MODE } from '../lib/modes'
import { navigate, pagePath } from '../lib/router'
import type { ModeInfo, Page, SharedMode, SharedPage } from '../lib/types'
import { toastError } from '../state/feedback'
import { drawerStore, openDialog } from '../state/ui'
import { actions, workspaceStore } from '../state/workspace'
import { MenuDivider, MenuItem, MenuLabel, MenuTile, MenuTiles, openMenu } from '../ui/Menu'
import { Sign } from '../ui/Mode'

/* What can be done with a page or a mode, wherever it is listed. The same menu opens from its “more” button,
   with a right click, and on phones by holding it down. */

const leaveDrawer = () => drawerStore.set(false)
const copyOf = async (page: Pick<Page, 'id' | 'title' | 'icon'>) => {
  try {
    await keepCopy({ title: page.title, icon: page.icon, blocks: (await api.pages.blocks(page.id)).blocks })
  } catch (err) {
    toastError(errorMessage(err))
  }
}

function PageItems({ page }: { page: Page }) {
  const { modes } = workspaceStore.get()
  return (
    <>
      <MenuItem icon={<ArrowUpRight aria-hidden />} onSelect={() => { leaveDrawer(); navigate(pagePath(page.id)) }}>Open</MenuItem>
      <MenuItem icon={<UserRoundPlus aria-hidden />} onSelect={() => { leaveDrawer(); openDialog({ type: 'share', pageId: page.id }) }}>Share</MenuItem>
      <MenuItem icon={page.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />} onSelect={() => void actions.togglePin(page)}>{page.pinned ? 'Unpin' : 'Pin'}</MenuItem>
      <MenuItem icon={<Pencil aria-hidden />} onSelect={() => { leaveDrawer(); openDialog({ type: 'rename', pageId: page.id }) }}>Name and icon</MenuItem>
      <MenuItem icon={<FilePlus2 aria-hidden />} onSelect={() => { leaveDrawer(); openDialog({ type: 'new-page', parentId: page.id }) }}>New sub-page</MenuItem>
      <MenuItem icon={<CopyPlus aria-hidden />} onSelect={() => { leaveDrawer(); void copyOf(page) }}>Make a copy</MenuItem>
      {modes.length > 1 && <>
        <MenuDivider />
        <MenuLabel>Move to</MenuLabel>
        <MenuTiles>
          {modes.map((m) => <MenuTile key={m.name} label={m.name} icon={<Sign tone={m.tone} symbol={m.symbol} />} checked={m.name === page.mode} onSelect={() => { if (m.name !== page.mode) void actions.updatePage(page.id, { mode: m.name, parent_page_id: null }) }} />)}
        </MenuTiles>
      </>}
      <MenuDivider />
      <MenuItem icon={<Trash2 aria-hidden />} danger onSelect={() => void actions.trashPage(page)}>Move to trash</MenuItem>
    </>
  )
}
export const pageMenu = (page: Page) => (e: MouseEvent<HTMLElement>) => openMenu(e, page.title, <PageItems page={page} />)

function ModeItems({ mode }: { mode: ModeInfo }) {
  return (
    <>
      <MenuLabel>{mode.name}</MenuLabel>
      <MenuItem icon={<UserRoundPlus aria-hidden />} onSelect={() => { leaveDrawer(); openDialog({ type: 'share-mode', mode: mode.name }) }}>{mode.shared ? 'Who can open it' : 'Share this mode'}</MenuItem>
      <MenuItem icon={<FilePlus2 aria-hidden />} onSelect={() => { leaveDrawer(); void actions.setMode(mode.name); openDialog({ type: 'new-page' }) }}>New page here</MenuItem>
      <MenuItem icon={<Settings2 aria-hidden />} onSelect={() => { leaveDrawer(); openDialog({ type: 'mode', mode: mode.name }) }}>Name, colour and sign</MenuItem>
      {mode.name !== HOME_MODE && <>
        <MenuDivider />
        <MenuItem icon={<Trash2 aria-hidden />} danger onSelect={() => { leaveDrawer(); openDialog({ type: 'mode', mode: mode.name, focus: 'delete' }) }}>Delete mode</MenuItem>
      </>}
    </>
  )
}
export const modeMenu = (mode: ModeInfo) => (e: MouseEvent<HTMLElement>) => openMenu(e, `${mode.name} mode`, <ModeItems mode={mode} />)

export const sharedPageMenu = (page: SharedPage) => (e: MouseEvent<HTMLElement>) => openMenu(e, page.title, <>
  <MenuItem icon={<ArrowUpRight aria-hidden />} onSelect={() => { leaveDrawer(); navigate(pagePath(page.id)) }}>Open</MenuItem>
  <MenuItem icon={<CopyPlus aria-hidden />} onSelect={() => { leaveDrawer(); void copyOf(page) }}>Save a copy</MenuItem>
  {!page.mode_share_id && <><MenuDivider /><MenuItem icon={<LogOut aria-hidden />} danger onSelect={() => void actions.leaveSharedPage(page)}>Take off my list</MenuItem></>}
</>)
export const sharedModeMenu = (mode: SharedMode) => (e: MouseEvent<HTMLElement>) => openMenu(e, `${mode.owner_name}’s ${mode.name}`, <>
  {mode.role === 'edit' && <MenuItem icon={<FilePlus2 aria-hidden />} onSelect={() => { leaveDrawer(); void actions.createSharedPage(mode) }}>New page here</MenuItem>}
  <MenuItem icon={<LogOut aria-hidden />} danger onSelect={() => void actions.leaveSharedMode(mode)}>Take off my list</MenuItem>
</>)
