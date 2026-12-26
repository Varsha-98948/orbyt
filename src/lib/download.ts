/** Saves data as a file on the user's device. */
export function downloadJson(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${name.replace(/[\\/:*?"<>|]+/g, '-')}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
