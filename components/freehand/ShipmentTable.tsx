"use client"

import { useRouter } from "next/navigation"
import { AlertTriangle, Inbox } from "lucide-react"
import { cn } from "@/lib/utils"
import { FastLink } from "@/components/ui/fast-link"
import { FH_ITEM_MAP, formatFhDate } from "@/lib/constants/freehand"
import type { FhShipmentSummary } from "@/lib/types/freehand"
import { DueText, ProgressBar, ShipmentStatusBadge, routeText, str, vesselText } from "./freehand-ui"
import { TableRowsSkeleton } from "./skeletons"

const href = (s: FhShipmentSummary) => `/freehand/${s.id}`

/** Short name of the checkpoint behind next_due_at ("SI cut-off", "Draft BL approval"). */
function nextDueName(key: string | null): string {
  if (!key) return ""
  const def = FH_ITEM_MAP[key]
  return def?.cutoff ?? def?.label ?? key
}

function OverdueBadge({ count }: { count: number }) {
  if (count <= 0) return null
  return (
    <span className="inline-flex h-6 items-center gap-1 rounded-full bg-red-100 px-2 text-xs font-semibold text-red-700 dark:bg-red-500/25 dark:text-red-300">
      <AlertTriangle className="h-3 w-3" strokeWidth={2} />
      {count} overdue
    </span>
  )
}

function NextCutoff({ s, now }: { s: FhShipmentSummary; now: string }) {
  if (s.shipment_status !== "ONGOING" || !s.next_due_at) return <span className="text-muted-foreground">—</span>
  return (
    <span className="flex flex-col gap-0.5">
      <span className="truncate text-xs text-muted-foreground">{nextDueName(s.next_due_key)}</span>
      <DueText dueAt={s.next_due_at} status="PENDING" now={now} compact />
    </span>
  )
}

export function ShipmentTable({ rows, loading, fetching, error, now, emptyTitle, emptyBody }: {
  rows: FhShipmentSummary[]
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
        <span className="flex h-9 w-9 items-center justify-center rounded-md border border-border text-muted-foreground">
          <Inbox className="h-4 w-4" strokeWidth={1.75} />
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
        <table className="w-full min-w-[920px] text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/40 text-left text-xs text-muted-foreground">
              <th className="px-4 py-2.5 font-medium">Booking</th>
              <th className="px-3 py-2.5 font-medium">Shipper</th>
              <th className="px-3 py-2.5 font-medium">Line · Vessel / Voy</th>
              <th className="px-3 py-2.5 font-medium">POL → POD</th>
              <th className="px-3 py-2.5 font-medium">ETD</th>
              <th className="px-3 py-2.5 font-medium">Progress</th>
              <th className="px-3 py-2.5 font-medium">Next cut-off</th>
              <th className="px-4 py-2.5 font-medium">
                <span className="sr-only">Overdue</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const to = href(s)
              return (
                <tr
                  key={s.id}
                  onClick={() => router.push(to)}
                  onMouseEnter={() => router.prefetch(to)}
                  className={cn(
                    "cursor-pointer border-b border-border align-top transition-colors last:border-0 hover:bg-accent/40",
                    s.items_overdue > 0 && s.shipment_status === "ONGOING" && "bg-red-50/40 dark:bg-red-950/20",
                  )}
                >
                  <td className="px-4 py-3">
                    <FastLink
                      href={to}
                      onClick={(e) => e.stopPropagation()}
                      className="whitespace-nowrap font-semibold text-foreground hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {s.booking_no}
                    </FastLink>
                    <div className="mt-0.5 flex items-center gap-2">
                      <span className="font-mono text-[11px] text-muted-foreground">{s.ref}</span>
                      {s.shipment_status !== "ONGOING" && <ShipmentStatusBadge status={s.shipment_status} className="h-5 px-2 text-[11px]" />}
                    </div>
                  </td>
                  <td className="max-w-[200px] px-3 py-3">
                    <div className="truncate text-foreground" title={str(s.shipper)}>{str(s.shipper) || "—"}</div>
                    {str(s.consignee) && (
                      <div className="truncate text-xs text-muted-foreground" title={str(s.consignee)}>{s.consignee}</div>
                    )}
                  </td>
                  <td className="max-w-[180px] px-3 py-3">
                    <div className="truncate text-foreground" title={vesselText(s.vessel, s.voyage)}>{vesselText(s.vessel, s.voyage) || "—"}</div>
                    {str(s.shipping_line) && <div className="truncate text-xs text-muted-foreground">{s.shipping_line}</div>}
                  </td>
                  <td className="max-w-[220px] truncate px-3 py-3 text-muted-foreground" title={routeText(s.pol, s.pod)}>
                    {routeText(s.pol, s.pod) || "—"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-foreground">{formatFhDate(s.etd)}</td>
                  <td className="w-32 px-3 py-3 pt-4">
                    <ProgressBar done={s.items_done} total={s.items_total} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">
                    <NextCutoff s={s} now={now} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    {s.shipment_status === "ONGOING" && <OverdueBadge count={s.items_overdue} />}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <ul className="divide-y divide-border md:hidden">
        {rows.map((s) => (
          <li key={s.id}>
            <FastLink
              href={href(s)}
              className={cn(
                "block space-y-2 px-4 py-3.5 transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                s.items_overdue > 0 && s.shipment_status === "ONGOING" && "bg-red-50/40 dark:bg-red-950/20",
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-foreground">{s.booking_no}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    <span className="font-mono">{s.ref}</span>
                    {str(s.shipper) && <> · {s.shipper}</>}
                  </p>
                </div>
                {s.shipment_status === "ONGOING" ? (
                  <OverdueBadge count={s.items_overdue} />
                ) : (
                  <ShipmentStatusBadge status={s.shipment_status} />
                )}
              </div>
              {routeText(s.pol, s.pod) && <p className="truncate text-xs text-muted-foreground">{routeText(s.pol, s.pod)}</p>}
              <p className="truncate text-xs text-muted-foreground">
                {[str(s.shipping_line), vesselText(s.vessel, s.voyage), s.etd ? `ETD ${formatFhDate(s.etd)}` : ""]
                  .filter(Boolean)
                  .join(" · ") || "No vessel details yet"}
              </p>
              <div className="flex items-center gap-4">
                <ProgressBar done={s.items_done} total={s.items_total} className="flex-1" />
                {s.shipment_status === "ONGOING" && s.next_due_at && (
                  <span className="shrink-0 text-right text-xs">
                    <span className="text-muted-foreground">{nextDueName(s.next_due_key)} </span>
                    <DueText dueAt={s.next_due_at} status="PENDING" now={now} compact className="inline-flex" />
                  </span>
                )}
              </div>
            </FastLink>
          </li>
        ))}
      </ul>
    </div>
  )
}
