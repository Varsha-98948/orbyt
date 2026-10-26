export interface UserProfile {
  id: string
  email: string
  name: string
}

export interface Workspace {
  id: string
  user_id: string
  name: string
  description?: string
  settings?: Record<string, unknown>
  created_at: string
  updated_at: string
}

export type OrbytMode = 'Study' | 'Build' | 'Focus' | 'Personal'

export interface WorkspacePage {
  id: string
  workspace_id: string
  title: string
  content: string
  icon: string
  mode: OrbytMode
  created_at: string
  updated_at: string
}

export interface WorkspaceResponse {
  ok: boolean
  workspace?: Workspace
  user?: UserProfile
  error?: string
}

export interface PagesResponse {
  ok: boolean
  pages?: WorkspacePage[]
  page?: WorkspacePage
  deletedId?: string
  error?: string
}

function getAuthHeaders(token?: string): HeadersInit {
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }
  return headers
}

export async function fetchUserWorkspace(token?: string): Promise<WorkspaceResponse> {
  const res = await fetch('/api/workspace', {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  return res.json()
}

export async function updateUserWorkspace(
  data: { name?: string; description?: string; settings?: Record<string, unknown> },
  token?: string
): Promise<WorkspaceResponse> {
  const res = await fetch('/api/workspace', {
    method: 'PATCH',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify(data),
  })
  return res.json()
}

export async function fetchWorkspacePages(
  mode?: OrbytMode,
  token?: string
): Promise<WorkspacePage[]> {
  const url = mode ? `/api/workspace/pages?mode=${encodeURIComponent(mode)}` : '/api/workspace/pages'
  const res = await fetch(url, {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data: PagesResponse = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to fetch pages')
  }
  return data.pages || []
}

export async function createWorkspacePage(
  page: { title: string; content?: string; icon?: string; mode: OrbytMode },
  token?: string
): Promise<WorkspacePage> {
  const res = await fetch('/api/workspace/pages', {
    method: 'POST',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify(page),
  })
  const data: PagesResponse = await res.json()
  if (!data.ok || !data.page) {
    throw new Error(data.error || 'Failed to create page')
  }
  return data.page
}

export async function updateWorkspacePage(
  id: string,
  updates: { title?: string; content?: string; icon?: string; mode?: OrbytMode },
  token?: string
): Promise<WorkspacePage> {
  const res = await fetch(`/api/workspace/pages/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify(updates),
  })
  const data: PagesResponse = await res.json()
  if (!data.ok || !data.page) {
    throw new Error(data.error || 'Failed to update page')
  }
  return data.page
}

export async function deleteWorkspacePage(id: string, token?: string): Promise<void> {
  const res = await fetch(`/api/workspace/pages/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data: PagesResponse = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to delete page')
  }
}
