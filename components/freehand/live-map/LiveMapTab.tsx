"use client"

// Live map tab: "On the water" list + world map. Loaded with next/dynamic (ssr: false) from the
// dashboard, so this file, the sea-lane tables and (in its own chunk) maplibre-gl stay out of the
// main bundle. Data comes from GET /api/freehand/map (bounded, ≤ 300 rows), so search runs here.

import { useCallback, useMemo, useRef, useState } from "react"
import dynamic from "next/dynamic"
import { useQuery } from "@tanstack/react-query"
import { ArrowRight, Search, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { FastLink } from "@/components/ui/fast-link"
import { formatFhDate } from "@/lib/constants/freehand"
import { laneRoute } from "@/lib/freehand-ports"
import { pointAt, type Pt } from "@/lib/freehand-lanes"
import type { FhMapShipment } from "@/lib/types/freehand-map"
import { errMsg } from "@/components/freehand/freehand-queries"
import { fhMapQuery } from "./map-query"
import { LiveMapSkeleton, MapAreaSkeleton } from "./LiveMapSkeleton"
import type { MapFleetDot, MapFocus } from "./MapCanvas"

const MapCanvas = dynamic(() => import("./MapCanvas"), { ssr: false, loading: () => <MapAreaSkeleton /> })

const DAY_MS = 86_400_000
const POPUP_W = 300

// IST wall-clock strings compared as if they were UTC — only differences matter.
const dayMs = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`)
const nowMs = (now: string) => Date.parse(`${now.replace(" ", "T")}:00Z`)

/** Share of the voyage elapsed (links-demo rule): an overdue ETA is pushed to tomorrow so the ship never "arrives" on its own. */
function voyageProgress(departure: string, eta: string, now: string): number {
  const dep = dayMs(departure)
  const t = nowMs(now)
  const end = Math.max(dayMs(eta), t + DAY_MS)
  if (!(end > dep)) return 0
  return Math.min(0.985, Math.max(0, (t - dep) / (end - dep)))
}

interface Item {
  s: FhMapShipment
  route: Pt[] | null
  progress: number
  /** Whole days from today (IST) to the ETA; negative = ETA passed. */
  daysLeft: number
  hay: string
}

const shortDate = (d: string | null | undefined) => {
  const f = formatFhDate(d)
  return f.length > 6 ? f.replace(/ \d{4}$/, "") : f
}

function etaWords(days: number) {
  if (days === 0) return { text: "due today", tone: "text-amber-700 dark:text-amber-400" }
  if (days < 0) return { text: `${-days} d past ETA`, tone: "text-red-600 dark:text-red-400" }
  return { text: `${days} d to go`, tone: "text-muted-foreground" }
}

function Tag({ children, tone = "muted" }: { children: React.ReactNode; tone?: "muted" | "live" }) {
  return (
    <span
      className={cn(
        "rounded px-1 py-px text-[9px] font-semibold uppercase leading-none tracking-wide",
        tone === "live" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
      )}
    >
      {children}
    </span>
  )
}

const qtyText = (s: FhMapShipment) =>
  [s.container_qty ? `${s.container_qty} x` : "", s.container_type ?? ""].join(" ").trim()

const partiesText = (s: FhMapShipment) =>
  [s.shipper, s.consignee].filter(Boolean).join(" → ") || s.booking_no || "—"

function ShipCard({ item, selected, onSelect }: { item: Item; selected: boolean; onSelect: (id: string) => void }) {
  const { s, route, progress, daysLeft } = item
  const eta = etaWords(daysLeft)
  const qty = qtyText(s)
  return (
    <li data-fh-id={s.id}>
      <button
        type="button"
        aria-pressed={selected}
        onClick={() => onSelect(s.id)}
        className={cn(
          "w-full border-b border-border px-4 py-3 text-left transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          selected ? "bg-accent/60 shadow-[inset_3px_0_0_hsl(var(--destructive))]" : "hover:bg-muted/50",
        )}
      >
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-mono text-sm font-semibold text-foreground">{s.ref}</span>
          <span className="flex shrink-0 items-center gap-1 text-xs text-foreground">
            ETA {shortDate(s.eta)} <Tag>est.</Tag>
          </span>
        </div>
        <p className="mt-0.5 truncate text-xs text-muted-foreground" title={partiesText(s)}>
          {partiesText(s)}
        </p>
        <p className="mt-1 truncate text-xs text-foreground">
          {qty && <span className="text-muted-foreground">{qty} · </span>}
          {s.pol || "?"} <span className="text-muted-foreground">→</span> {s.pod || "?"}
        </p>
        <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
          <span className="truncate text-muted-foreground">{s.shipping_line || "Carrier not set"}</span>
          <span className={cn("shrink-0 font-medium", eta.tone)}>{eta.text}</span>
        </div>
        {route ? (
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-label={`Voyage ${Math.round(progress * 100)}% elapsed`}>
            <div
              className={cn("h-full rounded-full", selected ? "bg-destructive" : "bg-primary")}
              style={{ width: `${Math.max(3, progress * 100)}%` }}
            />
          </div>
        ) : (
          <p className="mt-1.5 text-[11px] italic text-muted-foreground">No position: port not on the lane map</p>
        )}
      </button>
    </li>
  )
}

function Popup({ item, onClose }: { item: Item; onClose: () => void }) {
  const { s } = item
  const vessel = [s.vessel, s.voyage && `V. ${s.voyage}`].filter(Boolean).join(" ")
  const rows: [string, React.ReactNode][] = [
    ["Route", <>{s.pol || "?"} → {s.pod || "?"}</>],
    ["Departure", <>{formatFhDate(s.departure)} <Tag tone={s.departure_actual ? "live" : "muted"}>{s.departure_actual ? "ATD" : "ETD est."}</Tag></>],
    ["ETA", <>{formatFhDate(s.eta)} <Tag>est.</Tag></>],
    ["Containers", qtyText(s) || "—"],
    ["Booking", s.booking_no || "—"],
  ]
  return (
    <div
      className={cn(
        "border-t border-border bg-card p-4 text-sm",
        "sm:absolute sm:right-3 sm:top-3 sm:z-[6] sm:w-[300px] sm:rounded-xl sm:border sm:shadow-lg",
      )}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <FastLink
            href={`/freehand/${s.id}`}
            className="inline-flex items-center gap-1 font-mono text-sm font-semibold text-primary hover:underline"
          >
            {s.ref} <ArrowRight className="h-3.5 w-3.5" />
          </FastLink>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="-mr-1 -mt-1 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1 truncate text-xs text-muted-foreground" title={partiesText(s)}>{partiesText(s)}</p>
        <p className="mt-2 truncate text-xs font-medium text-foreground">
          {[s.shipping_line, vessel].filter(Boolean).join(" · ") || "Carrier / vessel not set"}
        </p>
        <dl className="mt-3 space-y-1.5 text-xs">
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-baseline justify-between gap-3">
              <dt className="shrink-0 text-muted-foreground">{k}</dt>
              <dd className="flex min-w-0 items-center gap-1 truncate text-right text-foreground">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-destructive" style={{ width: `${Math.max(3, item.progress * 100)}%` }} />
        </div>
        <p className="mt-1 text-[11px] text-muted-foreground">
          {item.route ? `${Math.round(item.progress * 100)}% of the voyage elapsed (est.)` : "No position: port not on the lane map"}
        </p>
      </div>
    </div>
  )
}

export default function LiveMapTab({ now }: { now: string }) {
  const q = useQuery(fhMapQuery)
  const [text, setText] = useState("")
  // undefined = auto (first vessel with a position); null = nothing selected (fleet view).
  const [sel, setSel] = useState<string | null | undefined>(undefined)
  const listRef = useRef<HTMLUListElement>(null)
  const mapRef = useRef<HTMLDivElement>(null)

  const today = now.slice(0, 10)
  const items: Item[] = useMemo(() => {
    const rows = q.data?.shipments ?? []
    return rows.map((s) => ({
      s,
      route: laneRoute(s.pol, s.pod),
      progress: voyageProgress(s.departure, s.eta, now),
      daysLeft: Math.round((dayMs(s.eta) - dayMs(today)) / DAY_MS),
      hay: [s.ref, s.booking_no, s.shipper, s.consignee, s.shipping_line, s.vessel, s.voyage, s.pol, s.pod, s.container_type]
        .filter(Boolean)
        .join(" ")
        .toLowerCase(),
    }))
  }, [q.data, now, today])

  const needle = text.trim().toLowerCase()
  const shown = useMemo(() => (needle ? items.filter((i) => i.hay.includes(needle)) : items), [items, needle])

  const fleet: MapFleetDot[] = useMemo(
    () =>
      shown.flatMap((i) => {
        if (!i.route) return []
        const [lng, lat] = pointAt(i.route, i.progress)
        return [{ id: i.s.id, lng, lat }]
      }),
    [shown],
  )

  const selId = sel === undefined ? (shown.find((i) => i.route) ?? shown[0])?.s.id ?? null : sel
  const selected = selId ? items.find((i) => i.s.id === selId) ?? null : null

  const focus: MapFocus | null = useMemo(
    () =>
      selected?.route
        ? { id: selected.s.id, route: selected.route, progress: selected.progress, origin: selected.s.pol ?? "", dest: selected.s.pod ?? "" }
        : null,
    [selected],
  )

  const pickFromList = useCallback((id: string) => {
    setSel((cur) => (cur === id ? null : id))
    // Stacked layout: bring the map into view after choosing from the list.
    if (window.innerWidth < 1024) mapRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
  }, [])

  const pickFromMap = useCallback((id: string) => {
    setSel(id)
    requestAnimationFrame(() => {
      listRef.current?.querySelector(`[data-fh-id="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: "smooth", block: "nearest" })
    })
  }, [])

  if (q.isPending) return <LiveMapSkeleton />

  if (q.isError) {
    return (
      <div className="flex flex-col items-center gap-3 px-4 py-16 text-center">
        <p className="text-sm text-foreground">Could not load the live map.</p>
        <p className="text-xs text-muted-foreground">{errMsg(q.error)}</p>
        <Button variant="outline" size="sm" onClick={() => void q.refetch()}>Try again</Button>
      </div>
    )
  }

  const data = q.data
  const total = data.in_transit + data.not_sailed
  const capped = data.in_transit > data.shipments.length
  const notDrawn = items.filter((i) => !i.route).length
  const clock = `${formatFhDate(today)}, ${now.slice(11, 16)} IST`

  return (
    <div className="flex flex-col lg:h-[clamp(540px,calc(100dvh-15rem),780px)] lg:flex-row">
      <aside className="flex min-h-0 flex-col border-b border-border lg:w-[360px] lg:shrink-0 lg:border-b-0 lg:border-r">
        <div className="space-y-2.5 border-b border-border p-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground">On the water</h2>
            <span className="text-xs tabular-nums text-muted-foreground">
              <span className="font-semibold text-foreground">{data.in_transit}</span> of {total} in transit
              {q.isFetching && <span className="ml-1.5 text-muted-foreground/70">· updating</span>}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Each vessel is placed along its sea lane by the share of the voyage elapsed between departure and ETA{" "}
            <Tag>est.</Tag>
          </p>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Search ref, shipper, vessel, port..."
              aria-label="Search shipments on the water"
              className="h-9 pl-8 pr-8"
            />
            {text && (
              <button
                type="button"
                onClick={() => setText("")}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {capped && (
            <p className="text-[11px] text-muted-foreground">
              Showing the {data.shipments.length} soonest arrivals of {data.in_transit}.
            </p>
          )}
        </div>

        <ul ref={listRef} className="max-h-[42vh] min-h-0 flex-1 overflow-y-auto lg:max-h-none">
          {shown.map((i) => (
            <ShipCard key={i.s.id} item={i} selected={i.s.id === selId} onSelect={pickFromList} />
          ))}
          {shown.length === 0 && (
            <li className="px-4 py-10 text-center">
              <p className="text-sm font-medium text-foreground">
                {needle ? "No matching shipments" : "Nothing on the water right now"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {needle
                  ? "Try a reference, shipper, vessel or port."
                  : "Shipments appear here from their departure date (ATD, else ETD) until 3 days after ETA."}
              </p>
            </li>
          )}
        </ul>
      </aside>

      <div ref={mapRef} className="relative min-w-0 flex-1 scroll-mt-4">
        <div className="relative h-[55vh] min-h-[320px] lg:h-full">
          <MapCanvas
            fleet={fleet}
            focus={focus}
            onSelect={pickFromMap}
            clock={clock}
            atSea={data.in_transit}
            notDrawn={notDrawn}
            popupRight={selected ? POPUP_W + 12 : 0}
          />
        </div>
        {selected && <Popup item={selected} onClose={() => setSel(null)} />}
      </div>
    </div>
  )
}
