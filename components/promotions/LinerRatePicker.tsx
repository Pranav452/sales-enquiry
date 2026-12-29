"use client"

import { useMemo, useState } from "react"
import dynamic from "next/dynamic"
import { Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useUser } from "@/components/layout/UserContext"
import { useDebounced, usePagedList } from "@/lib/hooks/usePagedList"
import { SHIPPING_LINES } from "@/lib/constants/dropdowns"
import { cn } from "@/lib/utils"
import { fmtDate } from "@/lib/promotions"
import { Notice, Pager, selectCls, td, th } from "./shared"

const RateImportModal = dynamic(() => import("@/components/rates/RateImportModal").then((m) => m.RateImportModal), { ssr: false })

export interface LinerRate {
  id: number; line: string; origin_port: string | null; port: string | null; country: string; currency: string
  rate_20: number | null; rate_40: number | null; valid_to: string | null; transit_days: number | null
  surcharges: string | null; notes: string | null
}

export function LinerRatePicker({ added, onAdd, onCopyCharges }: {
  added: Set<string>
  onAdd: (rates: LinerRate[]) => void
  onCopyCharges: (text: string) => void
}) {
  const isAdmin = useUser()?.role === "admin"
  const [q, setQ] = useState("")
  const [origin, setOrigin] = useState("")
  const [line, setLine] = useState("")
  const [page, setPage] = useState(1)
  const [importing, setImporting] = useState(false)
  const dq = useDebounced(q.trim())
  const dOrigin = useDebounced(origin.trim())
  const params = useMemo(() => ({ q: dq, origin: dOrigin, line }), [dq, dOrigin, line])
  const list = usePagedList<LinerRate>("/api/promotions/liner-rates", page, params)
  const fresh = list.rows.filter((r) => !added.has(`fr-${r.id}`))

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} placeholder="Destination port or country" aria-label="Destination" className="w-56" />
        <Input value={origin} onChange={(e) => { setOrigin(e.target.value); setPage(1) }} placeholder="Origin port" aria-label="Origin" className="w-40" />
        <select value={line} onChange={(e) => { setLine(e.target.value); setPage(1) }} aria-label="Shipping line" className={selectCls}>
          <option value="">All shipping lines</option>
          {SHIPPING_LINES.map((l) => <option key={l}>{l}</option>)}
        </select>
        <Button type="button" variant="outline" disabled={!fresh.length} onClick={() => onAdd(fresh)}>Add all on page</Button>
        {isAdmin && (
          <Button type="button" variant="outline" className="ml-auto" onClick={() => setImporting(true)}>
            <Upload className="h-4 w-4" /> Upload liner rate sheet
          </Button>
        )}
      </div>
      {list.error && <Notice tone="error">{list.error}</Notice>}
      <div className={cn("overflow-x-auto rounded-lg border border-border", list.isFetching && "opacity-60")}>
        <table className="w-full text-sm">
          <thead><tr className="border-b border-border bg-muted/50">
            <th className={th}>Destination</th><th className={th}>Line</th><th className={th}>Origin</th>
            <th className={th}>20&apos;</th><th className={th}>40&apos;</th><th className={th}>Valid until</th><th className={th}>Surcharges / notes</th><th />
          </tr></thead>
          <tbody>
            {list.rows.map((r) => {
              const extra = [r.surcharges, r.notes].filter(Boolean).join(" | ")
              const has = added.has(`fr-${r.id}`)
              return (
                <tr key={r.id} className="border-b border-border last:border-0">
                  <td className={td}>{r.port || r.country}<span className="ml-1.5 text-xs text-muted-foreground">{r.port ? r.country : ""}</span></td>
                  <td className={cn(td, "whitespace-nowrap")}>{r.line}</td>
                  <td className={cn(td, "text-muted-foreground")}>{r.origin_port ?? "-"}</td>
                  <td className={cn(td, "whitespace-nowrap")}>{r.rate_20 ?? "-"}</td>
                  <td className={cn(td, "whitespace-nowrap")}>{r.rate_40 ?? "-"} <span className="text-xs text-muted-foreground">{r.currency}</span></td>
                  <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>{fmtDate(r.valid_to)}</td>
                  <td className={cn(td, "max-w-[220px]")}>
                    {extra && <span className="block truncate text-xs text-muted-foreground" title={extra}>{extra}</span>}
                    {r.surcharges && <button type="button" onClick={() => onCopyCharges(r.surcharges!)} className="text-xs text-blue-600 hover:underline">Copy to charges</button>}
                  </td>
                  <td className={cn(td, "text-right")}>
                    <Button type="button" size="sm" variant={has ? "ghost" : "outline"} disabled={has} onClick={() => onAdd([r])}>{has ? "Added" : "Add"}</Button>
                  </td>
                </tr>
              )
            })}
            {!list.rows.length && <tr><td colSpan={8} className="py-6 text-center text-sm text-muted-foreground">{list.isLoading ? "Loading..." : "No current liner rates match."}</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager page={page} totalPages={list.totalPages} onPage={setPage} />
      {importing && <RateImportModal onClose={() => setImporting(false)} onImported={() => { void list.invalidate() }} />}
    </div>
  )
}
