// Loading skeletons for the Freehand Tracker. No hooks, so loading.tsx (a server
// component) and the client pages can share them.

const bar = "animate-pulse rounded bg-muted"

export function StatsSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="rounded-xl border border-border bg-card p-4">
          <div className={`${bar} h-3 w-24`} />
          <div className={`${bar} mt-3 h-7 w-12`} />
        </div>
      ))}
    </div>
  )
}

export function TableRowsSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-border px-4 py-3.5 last:border-0">
          <div className={`${bar} h-4 w-20`} />
          <div className={`${bar} h-4 w-28`} />
          <div className={`${bar} h-4 flex-1`} />
          <div className={`${bar} hidden h-4 w-32 md:block`} />
          <div className={`${bar} hidden h-1.5 w-24 md:block`} />
        </div>
      ))}
    </div>
  )
}

export function DashboardSkeleton() {
  return (
    <div className="mx-auto max-w-screen-xl space-y-5 p-4" aria-busy="true" aria-label="Loading">
      <div className="flex items-end justify-between gap-4">
        <div className="space-y-2">
          <div className={`${bar} h-6 w-52`} />
          <div className={`${bar} h-4 w-72 bg-muted/70`} />
        </div>
        <div className={`${bar} h-9 w-32 rounded-md`} />
      </div>
      <StatsSkeleton />
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className={`${bar} h-8 w-20 rounded-full`} />
          ))}
          <div className={`${bar} ml-auto h-9 w-56 rounded-md`} />
        </div>
        <TableRowsSkeleton />
      </div>
    </div>
  )
}

export function ChecklistSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="border-b border-border bg-background px-4 py-4">
        <div className="mx-auto max-w-screen-xl space-y-3">
          <div className={`${bar} h-3 w-28`} />
          <div className={`${bar} h-6 w-64`} />
          <div className={`${bar} h-4 w-96 max-w-full bg-muted/70`} />
          <div className={`${bar} h-1.5 w-60`} />
        </div>
      </div>
      <div className="mx-auto grid max-w-screen-xl gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, s) => (
            <div key={s} className="overflow-hidden rounded-xl border border-border bg-card">
              <div className="flex items-center gap-3 border-b border-border px-4 py-3">
                <div className={`${bar} h-6 w-6 rounded-full`} />
                <div className={`${bar} h-4 w-56`} />
              </div>
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="space-y-3 border-b border-border px-4 py-4 last:border-0">
                  <div className="flex items-center gap-3">
                    <div className={`${bar} h-5 w-5 rounded-full`} />
                    <div className={`${bar} h-4 flex-1`} />
                    <div className={`${bar} h-8 w-32 rounded-md`} />
                  </div>
                  <div className="grid gap-3 pl-8 sm:grid-cols-2 lg:grid-cols-4">
                    {Array.from({ length: 4 }).map((_, f) => (
                      <div key={f} className={`${bar} h-9 rounded-md bg-muted/70`} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="hidden space-y-4 lg:block">
          <div className="h-64 rounded-xl border border-border bg-card" />
          <div className="h-40 rounded-xl border border-border bg-card" />
        </div>
      </div>
    </div>
  )
}
