"use client"

import { Suspense, useCallback, useEffect, useMemo, useState } from "react"
import { useSearchParams } from "next/navigation"
import dynamic from "next/dynamic"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Globe2, ListChecks, Plus, Search, Ship, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useDebounced, usePagedList } from "@/lib/hooks/usePagedList"
import type { FhShipmentSummary, FhStats, FhTask } from "@/lib/types/freehand"
import { FH_ENDPOINT, FH_PAGE_SIZE, FH_TASKS_ENDPOINT, useFhStats } from "@/components/freehand/freehand-queries"
import { FilterChips, Pager, useIstNow, type ChipOption } from "@/components/freehand/freehand-ui"
import { StatsCards, type FhTab } from "@/components/freehand/StatsCards"
import { ShipmentTable } from "@/components/freehand/ShipmentTable"
import { TaskTable } from "@/components/freehand/TaskTable"
import { NewShipmentDrawer } from "@/components/freehand/NewShipmentDrawer"
import { DashboardSkeleton } from "@/components/freehand/skeletons"
import { fhMapQuery, warmLiveMap } from "@/components/freehand/live-map/map-query"
import { LiveMapSkeleton } from "@/components/freehand/live-map/LiveMapSkeleton"

// The live map (maplibre-gl, sea lanes, Natural Earth GeoJSON) loads only when its tab opens.
const LiveMapTab = dynamic(() => import("@/components/freehand/live-map/LiveMapTab"), {
  ssr: false,
  loading: () => <LiveMapSkeleton />,
})

// ─── URL state ─────────────────────────────────────────────────
// ?tab=tasks|map&view=…&tview=…&q=…&tq=…&page=…&tpage=…  (defaults are omitted)

type DashTab = FhTab | "map"
type ShipView = "ongoing" | "overdue" | "completed" | "cancelled" | "all"
type TaskView = "overdue" | "due_soon" | "open" | "mine"

const SHIP_VIEWS: readonly ShipView[] = ["ongoing", "overdue", "completed", "cancelled", "all"]
const TASK_VIEWS: readonly TaskView[] = ["overdue", "due_soon", "open", "mine"]

const DEFAULTS: Record<string, string> = { tab: "shipments", view: "ongoing", tview: "open", page: "1", tpage: "1" }

function pick<V extends string>(v: string | null, allowed: readonly V[], fallback: V): V {
  return v && (allowed as readonly string[]).includes(v) ? (v as V) : fallback
}

const pageNum = (v: string | null) => Math.max(1, Math.floor(Number(v)) || 1)

type SetParams = (patch: Record<string, string | number | null>) => void

/** Merge into the current query string without a navigation (keeps the page linkable). */
function useSetParams(): SetParams {
  return useCallback((patch) => {
    const p = new URLSearchParams(window.location.search)
    for (const [k, v] of Object.entries(patch)) {
      const s = v == null ? "" : String(v)
      if (!s || s === DEFAULTS[k]) p.delete(k)
      else p.set(k, s)
    }
    const qs = p.toString()
    if (qs === window.location.search.replace(/^\?/, "")) return
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname)
  }, [])
}

/** Search box text: local while typing, written to the URL once typing pauses. */
function useUrlSearch(param: "q" | "tq", initial: string, setParams: SetParams) {
  const [text, setText] = useState(initial)
  const debounced = useDebounced(text.trim(), 300)
  useEffect(() => {
    const current = new URLSearchParams(window.location.search).get(param) ?? ""
    if (current !== debounced) setParams({ [param]: debounced })
  }, [debounced, param, setParams])
  return { text, setText, debounced }
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative w-full sm:w-72">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-9 pl-8 pr-8"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}

// ─── Shipments tab ─────────────────────────────────────────────

const SHIP_EMPTY: Record<ShipView, [string, string]> = {
  ongoing: ["No ongoing shipments", "Create a shipment when a freehand booking is confirmed to start its checklist."],
  overdue: ["Nothing overdue", "No ongoing shipment has an activity past its cut-off."],
  completed: ["No completed shipments yet", "A shipment completes once every activity is Completed or Not Applicable."],
  cancelled: ["No cancelled shipments", "Cancelled shipments are listed here and can be reopened."],
  all: ["No shipments yet", "Create a shipment when a freehand booking is confirmed to start its checklist."],
}

function ShipmentsPanel({ view, page, initialQ, stats, now, setParams }: {
  view: ShipView
  page: number
  initialQ: string
  stats: FhStats | undefined
  now: string
  setParams: SetParams
}) {
  const search = useUrlSearch("q", initialQ, setParams)
  const params = useMemo(() => ({ view, q: search.debounced }), [view, search.debounced])
  const list = usePagedList<FhShipmentSummary>(FH_ENDPOINT, page, params, FH_PAGE_SIZE)

  const chips: ChipOption<ShipView>[] = [
    { value: "ongoing", label: "Ongoing", count: stats?.ongoing },
    { value: "overdue", label: "Overdue", tone: "danger" },
    { value: "completed", label: "Completed", count: stats?.completed },
    { value: "cancelled", label: "Cancelled", count: stats?.cancelled },
    { value: "all", label: "All", count: stats ? stats.ongoing + stats.completed + stats.cancelled : null },
  ]
  const [emptyTitle, emptyBody] = search.debounced
    ? ["No matching shipments", "Try a booking number, shipper, vessel, container or Shipping Bill number."]
    : SHIP_EMPTY[view]

  return (
    <>
      <div className="flex flex-col gap-3 border-b border-border p-3 sm:flex-row sm:items-center sm:justify-between">
        <FilterChips label="Shipment filter" options={chips} value={view} onChange={(v) => setParams({ view: v, page: null })} />
        <SearchBox
          value={search.text}
          onChange={(v) => { search.setText(v); if (page !== 1) setParams({ page: null }) }}
          placeholder="Search booking, shipper, vessel..."
        />
      </div>
      <ShipmentTable
        rows={list.rows}
        loading={list.isLoading}
        fetching={list.isFetching && !list.isLoading}
        error={list.error}
        now={now}
        emptyTitle={emptyTitle}
        emptyBody={emptyBody}
      />
      <Pager
        page={page}
        totalPages={list.totalPages}
        total={list.total}
        pageSize={FH_PAGE_SIZE}
        busy={list.isFetching}
        onPage={(p) => setParams({ page: p })}
      />
    </>
  )
}

// ─── Tasks tab ─────────────────────────────────────────────────

const TASK_EMPTY: Record<TaskView, [string, string]> = {
  overdue: ["No overdue activities", "Every open activity on ongoing shipments is within its cut-off."],
  due_soon: ["No cut-offs in the next 48 hours", "Activities with a deadline in the next two days appear here."],
  open: ["No open activities", "All activities on ongoing shipments are completed or not applicable."],
  mine: ["Nothing assigned to you", "Activities where you are the responsible person appear here."],
}

function TasksPanel({ view, page, initialQ, stats, now, setParams }: {
  view: TaskView
  page: number
  initialQ: string
  stats: FhStats | undefined
  now: string
  setParams: SetParams
}) {
  const search = useUrlSearch("tq", initialQ, setParams)
  const params = useMemo(() => ({ view, q: search.debounced }), [view, search.debounced])
  const list = usePagedList<FhTask>(FH_TASKS_ENDPOINT, page, params, FH_PAGE_SIZE)

  const chips: ChipOption<TaskView>[] = [
    { value: "overdue", label: "Overdue", count: stats?.overdue_tasks, tone: "danger" },
    { value: "due_soon", label: "Due in 48h", count: stats?.due_soon_tasks, tone: "warning" },
    { value: "open", label: "All open", count: stats?.open_tasks },
    { value: "mine", label: "Assigned to me", count: stats?.my_open_tasks },
  ]
  const [emptyTitle, emptyBody] = search.debounced
    ? ["No matching activities", "Try a booking number, shipper, vessel or person."]
    : TASK_EMPTY[view]

  return (
    <>
      <div className="flex flex-col gap-3 border-b border-border p-3 sm:flex-row sm:items-center sm:justify-between">
        <FilterChips label="Task filter" options={chips} value={view} onChange={(v) => setParams({ tview: v, tpage: null })} />
        <SearchBox
          value={search.text}
          onChange={(v) => { search.setText(v); if (page !== 1) setParams({ tpage: null }) }}
          placeholder="Search booking, shipper, person..."
        />
      </div>
      <TaskTable
        rows={list.rows}
        loading={list.isLoading}
        fetching={list.isFetching && !list.isLoading}
        error={list.error}
        now={now}
        emptyTitle={emptyTitle}
        emptyBody={emptyBody}
      />
      <Pager
        page={page}
        totalPages={list.totalPages}
        total={list.total}
        pageSize={FH_PAGE_SIZE}
        busy={list.isFetching}
        onPage={(p) => setParams({ tpage: p })}
      />
    </>
  )
}

// ─── Page ──────────────────────────────────────────────────────

function FreehandPageContent() {
  const sp = useSearchParams()
  const setParams = useSetParams()
  const now = useIstNow()
  const stats = useFhStats()
  const qc = useQueryClient()
  const [drawerOpen, setDrawerOpen] = useState(false)

  const tabParam = sp.get("tab")
  const tab: DashTab = tabParam === "tasks" || tabParam === "map" ? tabParam : "shipments"
  // Count for the Live map tab: fetched only once that tab is opened (or warmed by hover), then read from cache.
  const map = useQuery({ ...fhMapQuery, enabled: tab === "map" })
  const view = pick(sp.get("view"), SHIP_VIEWS, "ongoing")
  const tview = pick(sp.get("tview"), TASK_VIEWS, "open")
  const page = pageNum(sp.get("page"))
  const tpage = pageNum(sp.get("tpage"))

  const tabs: { key: DashTab; label: string; icon: typeof Ship; count?: number }[] = [
    { key: "shipments", label: "Shipments", icon: Ship, count: stats.data?.ongoing },
    { key: "tasks", label: "Tasks", icon: ListChecks, count: stats.data?.open_tasks },
    { key: "map", label: "Live map", icon: Globe2, count: map.data?.in_transit },
  ]

  return (
    <div className="mx-auto max-w-screen-xl space-y-5 p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Freehand Shipment Tracker</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Every freehand export booking, checked off from booking confirmation to vessel sailing.
          </p>
        </div>
        <Button onClick={() => setDrawerOpen(true)}>
          <Plus className="h-4 w-4" />
          New shipment
        </Button>
      </div>

      <StatsCards
        stats={stats.data}
        loading={stats.isPending}
        error={stats.error ? stats.error.message : null}
        activeTab={tab === "map" ? "shipments" : tab}
        activeView={tab === "map" ? "" : tab === "tasks" ? tview : view}
        onSelect={(t, v) =>
          setParams(t === "tasks" ? { tab: t, tview: v, tpage: null } : { tab: t, view: v, page: null })
        }
      />

      <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <div role="tablist" aria-label="Freehand views" className="flex items-center gap-0.5 border-b border-border px-2 sm:gap-1 sm:px-3">
          {tabs.map((t) => {
            const active = t.key === tab
            const Icon = t.icon
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setParams({ tab: t.key })}
                onMouseEnter={t.key === "map" ? () => warmLiveMap(qc) : undefined}
                onFocus={t.key === "map" ? () => warmLiveMap(qc) : undefined}
                className={cn(
                  "-mb-px inline-flex h-11 items-center gap-2 whitespace-nowrap border-b-2 px-2.5 text-sm font-medium transition-colors sm:px-3",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  active
                    ? "border-primary! text-foreground"
                    : "border-transparent! text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="hidden h-4 w-4 sm:block" strokeWidth={1.75} />
                {t.label}
                {t.count != null && (
                  <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums text-muted-foreground">
                    {t.count}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {tab === "map" ? (
          <LiveMapTab now={now} />
        ) : tab === "shipments" ? (
          <ShipmentsPanel
            view={view}
            page={page}
            initialQ={sp.get("q") ?? ""}
            stats={stats.data}
            now={now}
            setParams={setParams}
          />
        ) : (
          <TasksPanel
            view={tview}
            page={tpage}
            initialQ={sp.get("tq") ?? ""}
            stats={stats.data}
            now={now}
            setParams={setParams}
          />
        )}
      </section>

      <NewShipmentDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </div>
  )
}

export default function FreehandPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <FreehandPageContent />
    </Suspense>
  )
}
