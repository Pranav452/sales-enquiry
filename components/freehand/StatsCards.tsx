"use client"

import { AlertTriangle, CheckCircle2, Clock, Ship, UserCheck, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import type { FhStats } from "@/lib/types/freehand"
import { StatsSkeleton } from "./skeletons"

export type FhTab = "shipments" | "tasks"

interface CardDef {
  key: string
  label: string
  value: (s: FhStats) => number
  sub?: (s: FhStats) => string | null
  icon: LucideIcon
  tone?: "danger" | "warning" | "success"
  tab: FhTab
  view: string
}

const CARDS: CardDef[] = [
  { key: "ongoing", label: "Ongoing shipments", value: (s) => s.ongoing, icon: Ship, tab: "shipments", view: "ongoing",
    sub: (s) => (s.open_tasks ? `${s.open_tasks} open activities` : null) },
  { key: "overdue", label: "Overdue tasks", value: (s) => s.overdue_tasks, icon: AlertTriangle, tone: "danger", tab: "tasks", view: "overdue",
    sub: () => "Past their cut-off" },
  { key: "soon", label: "Cut-offs in 48h", value: (s) => s.due_soon_tasks, icon: Clock, tone: "warning", tab: "tasks", view: "due_soon",
    sub: () => "Due within 2 days" },
  { key: "completed", label: "Completed shipments", value: (s) => s.completed, icon: CheckCircle2, tone: "success", tab: "shipments", view: "completed",
    sub: (s) => (s.cancelled ? `${s.cancelled} cancelled` : null) },
  { key: "mine", label: "My open tasks", value: (s) => s.my_open_tasks, icon: UserCheck, tab: "tasks", view: "mine",
    sub: () => "Assigned to you" },
]

const VALUE_TONE: Record<NonNullable<CardDef["tone"]>, string> = {
  danger: "text-red-600 dark:text-red-400",
  warning: "text-amber-700 dark:text-amber-400",
  success: "text-green-700 dark:text-green-400",
}

/** KPI strip — each card jumps to the matching tab + filter. */
export function StatsCards({ stats, loading, error, activeTab, activeView, onSelect }: {
  stats: FhStats | undefined
  loading: boolean
  error: string | null
  activeTab: FhTab
  activeView: string
  onSelect: (tab: FhTab, view: string) => void
}) {
  if (loading && !stats) return <StatsSkeleton />
  if (error && !stats) {
    return (
      <div className="rounded-xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
        Could not load the summary: {error}
      </div>
    )
  }
  if (!stats) return null

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {CARDS.map((c) => {
        const value = c.value(stats)
        const active = activeTab === c.tab && activeView === c.view
        const Icon = c.icon
        const sub = c.sub?.(stats)
        return (
          <button
            key={c.key}
            type="button"
            onClick={() => onSelect(c.tab, c.view)}
            aria-pressed={active}
            className={cn(
              "flex flex-col rounded-xl border bg-card p-4 text-left shadow-sm transition-colors",
              "hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active ? "border-primary! ring-1 ring-primary" : "border-border",
            )}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">{c.label}</span>
              <Icon className={cn("h-4 w-4 shrink-0", c.tone && value > 0 ? VALUE_TONE[c.tone] : "text-muted-foreground")} strokeWidth={1.75} />
            </span>
            <span
              className={cn(
                "mt-2 text-2xl font-semibold leading-none tabular-nums",
                c.tone && value > 0 && c.tone !== "success" ? VALUE_TONE[c.tone] : "text-foreground",
              )}
            >
              {value}
            </span>
            {sub && <span className="mt-1.5 truncate text-xs text-muted-foreground">{sub}</span>}
          </button>
        )
      })}
    </div>
  )
}
