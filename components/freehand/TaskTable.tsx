"use client"

import { useRouter } from "next/navigation"
import { CheckCircle2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { FastLink } from "@/components/ui/fast-link"
import { FH_ITEM_MAP, FH_ITEM_STATUS_LABEL } from "@/lib/constants/freehand"
import type { FhTask } from "@/lib/types/freehand"
import { DueText, ITEM_STATUS_TONE, SECTION_TITLE, dueState, str } from "./freehand-ui"
import { TableRowsSkeleton } from "./skeletons"

export const taskHref = (t: Pick<FhTask, "shipment_id" | "item_key">) => `/freehand/${t.shipment_id}#item-${t.item_key}`

function StatusPill({ status }: { status: FhTask["status"] }) {
  const tone = ITEM_STATUS_TONE[status] ?? ITEM_STATUS_TONE.PENDING
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-xs font-medium", tone.pill)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", tone.dot)} aria-hidden />
      {FH_ITEM_STATUS_LABEL[status] ?? status}
    </span>
  )
}

function rowTone(t: FhTask, now: string) {
  const s = dueState(t, now)
  if (s === "overdue") return "bg-red-50/50 dark:bg-red-950/25"
  if (s === "soon") return "bg-amber-50/50 dark:bg-amber-950/20"
  return ""
}

export function TaskTable({ rows, loading, fetching, error, now, emptyTitle, emptyBody }: {
  rows: FhTask[]
  loading: boolean
  fetching: boolean
  error: string | null
  now: string
  emptyTitle: string
  emptyBody: string
}) {
  const router = useRouter()

  if (loading && rows.length === 0) return <TableRowsSkeleton />
  if (error && rows.length === 0) {
    return <p className="px-4 py-10 text-center text-sm text-destructive">{error}</p>
  }
  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
        <span className="flex h-9 w-9 items-center justify-center rounded-md border border-border text-green-600 dark:text-green-400">
          <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
        </span>
        <p className="text-sm font-medium text-foreground">{emptyTitle}</p>
        <p className="max-w-sm text-xs text-muted-foreground">{emptyBody}</p>
      </div>
    )
  }

  return (
    <div className={cn("transition-opacity", fetching && "opacity-60")}>
      {/* Desktop table */}
      <div className="relative hidden overflow-x-auto md:block">
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/40 text-left text-xs text-muted-foreground">
              <th className="px-4 py-2.5 font-medium">Activity</th>
              <th className="px-3 py-2.5 font-medium">Shipment</th>
              <th className="px-3 py-2.5 font-medium">Deadline</th>
              <th className="px-3 py-2.5 font-medium">Status</th>
              <th className="px-4 py-2.5 font-medium">Responsible</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const def = FH_ITEM_MAP[t.item_key]
              const to = taskHref(t)
              return (
                <tr
                  key={t.id}
                  onClick={() => router.push(to)}
                  onMouseEnter={() => router.prefetch(`/freehand/${t.shipment_id}`)}
                  className={cn("cursor-pointer border-b border-border align-top transition-colors last:border-0 hover:bg-accent/40", rowTone(t, now))}
                >
                  <td className="px-4 py-3">
                    <FastLink
                      href={to}
                      onClick={(e) => e.stopPropagation()}
                      className="font-medium text-foreground hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {def?.label ?? t.item_key}
                    </FastLink>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {def ? SECTION_TITLE[def.section] : ""}
                    </div>
                  </td>
                  <td className="max-w-[260px] px-3 py-3">
                    <div className="truncate font-medium text-foreground">{t.booking_no}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      <span className="font-mono">{t.ref}</span>
                      {str(t.shipper) && <> · {t.shipper}</>}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">
                    {t.due_at ? (
                      <>
                        {def?.cutoff && <div className="text-xs text-muted-foreground">{def.cutoff}</div>}
                        <DueText dueAt={t.due_at} status={t.status} now={now} compact />
                      </>
                    ) : (
                      <span className="text-muted-foreground">No deadline</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <StatusPill status={t.status} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                    {str(t.assigned_to_name) || <span className="italic">Unassigned</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <ul className="divide-y divide-border md:hidden">
        {rows.map((t) => {
          const def = FH_ITEM_MAP[t.item_key]
          return (
            <li key={t.id}>
              <FastLink
                href={taskHref(t)}
                className={cn(
                  "block space-y-1.5 px-4 py-3.5 transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  rowTone(t, now),
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 font-medium text-foreground">{def?.label ?? t.item_key}</p>
                  <StatusPill status={t.status} />
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {t.booking_no}
                  {str(t.shipper) && <> · {t.shipper}</>}
                </p>
                <div className="flex items-center justify-between gap-3 text-xs">
                  {t.due_at ? (
                    <DueText dueAt={t.due_at} status={t.status} now={now} compact />
                  ) : (
                    <span className="text-muted-foreground">No deadline</span>
                  )}
                  <span className="truncate text-muted-foreground">{str(t.assigned_to_name) || "Unassigned"}</span>
                </div>
              </FastLink>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
