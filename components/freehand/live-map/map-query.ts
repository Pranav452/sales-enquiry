"use client"

// Live map data + warm-up. Deliberately tiny: the dashboard page imports this statically, while
// the map UI, maplibre-gl and the sea-lane tables load only when the Live map tab opens
// (or is hovered — see warmLiveMap).

import type { QueryClient } from "@tanstack/react-query"
import { FH_ENDPOINT, fhFetch } from "@/components/freehand/freehand-queries"
import type { FhMapResponse } from "@/lib/types/freehand-map"

/** ["/api/freehand", "map"] — refreshed by invalidateFhLists() after any write. */
export const fhMapQuery = {
  queryKey: [FH_ENDPOINT, "map"] as const,
  queryFn: ({ signal }: { signal?: AbortSignal }) => fhFetch<FhMapResponse>(`${FH_ENDPOINT}/map`, { signal }),
  staleTime: 60_000,
}

let warmed = false

/** Start loading the map chunks and data before the tab is clicked (hover / focus / mousedown). */
export function warmLiveMap(qc: QueryClient) {
  void qc.prefetchQuery(fhMapQuery)
  if (warmed) return
  warmed = true
  void import("./LiveMapTab")
  void import("./MapCanvas")
}
