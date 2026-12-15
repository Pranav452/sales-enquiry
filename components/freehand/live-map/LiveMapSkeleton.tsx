// Placeholder while the Live map chunks load. No hooks, no map code — safe to import statically.

const bar = "animate-pulse rounded bg-muted"

/** Map area only (used while maplibre-gl loads). */
export function MapAreaSkeleton({ label = "Loading map..." }: { label?: string }) {
  return (
    <div className="absolute inset-0 grid place-items-center bg-muted/60 text-sm text-muted-foreground" aria-busy="true">
      {label}
    </div>
  )
}

/** Whole tab: list column + map area, same footprint as the loaded view. */
export function LiveMapSkeleton() {
  return (
    <div className="flex flex-col lg:h-[clamp(540px,calc(100dvh-15rem),780px)] lg:flex-row" aria-busy="true" aria-label="Loading live map">
      <div className="border-b border-border lg:w-[360px] lg:shrink-0 lg:border-b-0 lg:border-r">
        <div className="space-y-3 border-b border-border p-4">
          <div className={`${bar} h-5 w-36`} />
          <div className={`${bar} h-3 w-full bg-muted/70`} />
          <div className={`${bar} h-9 w-full rounded-md`} />
        </div>
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="space-y-2 border-b border-border px-4 py-3">
            <div className="flex justify-between"><div className={`${bar} h-4 w-20`} /><div className={`${bar} h-3 w-16`} /></div>
            <div className={`${bar} h-3 w-40`} />
            <div className={`${bar} h-1.5 w-full`} />
          </div>
        ))}
      </div>
      <div className="relative h-[55vh] min-h-[320px] flex-1 lg:h-auto">
        <MapAreaSkeleton />
      </div>
    </div>
  )
}
