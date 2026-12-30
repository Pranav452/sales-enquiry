export default function Loading() {
  return (
    <div className="mx-auto max-w-6xl animate-pulse space-y-4 px-4 py-6" aria-label="Loading">
      <div className="h-7 w-56 rounded bg-muted" />
      <div className="h-9 w-72 rounded bg-muted" />
      <div className="h-80 rounded-lg bg-muted" />
    </div>
  )
}
