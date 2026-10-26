export interface NeonHealthResponse {
  ok: boolean
  version?: string
  database?: string
  user?: string
  branch?: string
  serverTime?: string
  error?: string
}

export interface DemoItem {
  id: number
  title: string
  created_at: string
}

export interface NeonItemsResponse {
  ok: boolean
  items?: DemoItem[]
  item?: DemoItem
  deletedId?: number
  error?: string
}

export async function fetchNeonHealth(): Promise<NeonHealthResponse> {
  const res = await fetch('/api/health')
  return res.json()
}

export async function fetchDemoItems(): Promise<DemoItem[]> {
  const res = await fetch('/api/items')
  const data: NeonItemsResponse = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to fetch items')
  }
  return data.items || []
}

export async function addDemoItem(title: string): Promise<DemoItem> {
  const res = await fetch('/api/items', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  })
  const data: NeonItemsResponse = await res.json()
  if (!data.ok || !data.item) {
    throw new Error(data.error || 'Failed to add item')
  }
  return data.item
}

export async function deleteDemoItem(id: number): Promise<void> {
  const res = await fetch(`/api/items/${id}`, {
    method: 'DELETE',
  })
  const data: NeonItemsResponse = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to delete item')
  }
}
