/** The heading of the home screen, also seen before signing in. */
export function Today() {
  const now = new Date()
  return (
    <>
      <span className="today-day">{now.toLocaleDateString(undefined, { weekday: 'long' })}</span>{' '}
      <span className="today-date">{now.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}</span>
    </>
  )
}
