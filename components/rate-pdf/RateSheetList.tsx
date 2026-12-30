"use client"

import { useMemo, useState } from "react"
import { Trash2 } from "lucide-react"
import { FastLink } from "@/components/ui/fast-link"
import { Input } from "@/components/ui/input"
import { useDebounced, usePagedList } from "@/lib/hooks/usePagedList"
import { cn } from "@/lib/utils"
import { fmtDate, todayIST } from "@/lib/rate-pdf"
import { api, errText, Notice, Pager, td, th } from "@/components/ui/page-kit"

interface SheetRow { id: number; title: string; valid_to: string | null; item_count: number; created_name: string | null; updated_at: string }

function SheetList() {
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const dq = useDebounced(q.trim())
  const params = useMemo(() => ({ q: dq }), [dq])
  const list = usePagedList<SheetRow>("/api/rate-pdf/sheets", page, params)
  const [error, setError] = useState<string | null>(null)
  const today = todayIST()

  async function remove(s: SheetRow) {
    if (!confirm(`Delete "${s.title}"?`)) return
    setError(null)
    try { await api(`/api/rate-pdf/sheets/${s.id}`, { method: "DELETE" }); await list.invalidate() }
    catch (e) { setError(errText(e)) }
  }

  return (
    <div className="space-y-3">
      <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} placeholder="Search rate sheets..." aria-label="Search rate sheets" className="max-w-xs" />
      {(error ?? list.error) && <Notice tone="error">{error ?? list.error}</Notice>}
      {list.isLoading ? <p className="py-8 text-center text-sm text-muted-foreground">Loading...</p>
        : !list.rows.length ? !list.error && <p className="py-8 text-center text-sm text-muted-foreground">{dq ? "No matching rate sheets." : "No rate sheets yet. Create one from your liner rates."}</p>
        : (
          <div className={cn("overflow-x-auto rounded-lg border border-border", list.isFetching && "opacity-60")}>
            <table className="w-full text-sm">
              <thead><tr className="border-b border-border bg-muted/50">
                <th className={th}>Rate sheet</th><th className={th}>Routes</th><th className={th}>Valid until</th>
                <th className={th}>Created by</th><th className={th}>Updated</th><th />
              </tr></thead>
              <tbody>
                {list.rows.map((s) => (
                  <tr key={s.id} className="border-b border-border last:border-0 hover:bg-accent/30">
                    <td className={td}><FastLink href={`/rate-pdf/${s.id}`} className="font-medium text-blue-600 hover:underline">{s.title}</FastLink></td>
                    <td className={td}>{s.item_count}</td>
                    <td className={cn(td, "whitespace-nowrap")}>
                      {fmtDate(s.valid_to)}
                      {s.valid_to && s.valid_to < today && <span className="ml-2 text-xs font-medium text-red-600">Expired</span>}
                    </td>
                    <td className={cn(td, "text-muted-foreground")}>{s.created_name ?? "-"}</td>
                    <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>{fmtDate(s.updated_at)}</td>
                    <td className={cn(td, "whitespace-nowrap text-right")}>
                      <button type="button" aria-label={`Delete ${s.title}`} onClick={() => remove(s)} className="rounded p-1 text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      <Pager page={page} totalPages={list.totalPages} onPage={setPage} />
    </div>
  )
}

export function RateSheetList() {
  return (
    <div className="mx-auto max-w-6xl space-y-4 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Rate PDF</h1>
          <p className="text-sm text-muted-foreground">Pick routes from the liner rates, add your margin and download a PDF</p>
        </div>
        <FastLink href="/rate-pdf/new" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700">New Rate PDF</FastLink>
      </div>
      <SheetList />
    </div>
  )
}
