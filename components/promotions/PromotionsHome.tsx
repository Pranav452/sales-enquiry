"use client"

import { useMemo, useState } from "react"
import { Trash2 } from "lucide-react"
import { FastLink } from "@/components/ui/fast-link"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useDebounced, usePagedList } from "@/lib/hooks/usePagedList"
import { cn } from "@/lib/utils"
import { fmtDate, todayIST, type CampaignRow } from "@/lib/promotions"
import { api, errText, Notice, Pager, td, th } from "./shared"

interface SheetRow { id: number; title: string; valid_to: string | null; item_count: number; created_name: string | null; updated_at: string }

const NONE = {}

function SheetList() {
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const dq = useDebounced(q.trim())
  const params = useMemo(() => ({ q: dq }), [dq])
  const list = usePagedList<SheetRow>("/api/promotions/sheets", page, params)
  const [error, setError] = useState<string | null>(null)
  const today = todayIST()

  async function remove(s: SheetRow) {
    if (!confirm(`Delete "${s.title}"? Emails already sent and their PDFs are kept.`)) return
    setError(null)
    try { await api(`/api/promotions/sheets/${s.id}`, { method: "DELETE" }); await list.invalidate() }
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
                <th className={th}>Rate sheet</th><th className={th}>Destinations</th><th className={th}>Valid until</th>
                <th className={th}>Created by</th><th className={th}>Updated</th><th />
              </tr></thead>
              <tbody>
                {list.rows.map((s) => (
                  <tr key={s.id} className="border-b border-border last:border-0 hover:bg-accent/30">
                    <td className={td}><FastLink href={`/promotions/sheets/${s.id}`} className="font-medium text-blue-600 hover:underline">{s.title}</FastLink></td>
                    <td className={td}>{s.item_count}</td>
                    <td className={cn(td, "whitespace-nowrap")}>
                      {fmtDate(s.valid_to)}
                      {s.valid_to && s.valid_to < today && <span className="ml-2 text-xs font-medium text-red-600">Expired</span>}
                    </td>
                    <td className={cn(td, "text-muted-foreground")}>{s.created_name ?? "-"}</td>
                    <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>{fmtDate(s.updated_at)}</td>
                    <td className={cn(td, "whitespace-nowrap text-right")}>
                      <FastLink href={`/promotions/sheets/${s.id}/email`} className="mr-2 text-xs font-medium text-blue-600 hover:underline">Email</FastLink>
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

function CampaignList() {
  const [page, setPage] = useState(1)
  const list = usePagedList<CampaignRow>("/api/promotions/campaigns", page, NONE)
  if (list.error) return <Notice tone="error">{list.error}</Notice>
  if (list.isLoading) return <p className="py-8 text-center text-sm text-muted-foreground">Loading...</p>
  if (!list.rows.length) return <p className="py-8 text-center text-sm text-muted-foreground">No emails sent yet.</p>
  return (
    <div className="space-y-3">
      <div className={cn("overflow-x-auto rounded-lg border border-border", list.isFetching && "opacity-60")}>
        <table className="w-full text-sm">
          <thead><tr className="border-b border-border bg-muted/50">
            <th className={th}>Rate sheet</th><th className={th}>Date</th><th className={th}>Sender</th>
            <th className={th}>Sent</th><th className={th}>Still to send</th><th className={th}>Follow-up</th>
          </tr></thead>
          <tbody>
            {list.rows.map((c) => {
              const left = c.total - c.sent
              return (
                <tr key={c.id} className="border-b border-border last:border-0 hover:bg-accent/30">
                  <td className={td}><FastLink href={`/promotions/campaigns/${c.id}`} className="font-medium text-blue-600 hover:underline">{c.sheet_title}</FastLink></td>
                  <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>{fmtDate(c.created_at)}</td>
                  <td className={cn(td, "text-muted-foreground")}>{c.sender_name || "-"}</td>
                  <td className={cn(td, "whitespace-nowrap")}>{c.sent} of {c.total}</td>
                  <td className={cn(td, left ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>{left || "-"}</td>
                  <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>{fmtDate(c.follow_up_date)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <Pager page={page} totalPages={list.totalPages} onPage={setPage} />
    </div>
  )
}

export function PromotionsHome({ tab }: { tab: "sheets" | "emails" }) {
  return (
    <div className="mx-auto max-w-6xl space-y-4 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Rate Promotions</h1>
          <p className="text-sm text-muted-foreground">Build rate sheets with your margin, email them to shippers and follow up</p>
        </div>
        <FastLink href="/promotions/sheets/new" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700">New Rate Sheet</FastLink>
      </div>
      <Tabs defaultValue={tab}>
        <TabsList><TabsTrigger value="sheets">Rate sheets</TabsTrigger><TabsTrigger value="emails">Sent emails</TabsTrigger></TabsList>
        <TabsContent value="sheets" className="mt-4"><SheetList /></TabsContent>
        <TabsContent value="emails" className="mt-4"><CampaignList /></TabsContent>
      </Tabs>
    </div>
  )
}
