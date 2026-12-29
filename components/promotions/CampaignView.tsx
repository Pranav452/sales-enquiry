"use client"

import { useMemo, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, Mail } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { FastLink } from "@/components/ui/fast-link"
import { usePagedList } from "@/lib/hooks/usePagedList"
import { cn } from "@/lib/utils"
import { ACTIVITY_STATUSES } from "@/lib/constants/activities"
import { fmtDate, mailtoLink, todayIST, type CampaignRow, type RecipientRow } from "@/lib/promotions"
import { api, errText, Notice, Pager, selectCls, sendJson, td, th } from "./shared"

type Campaign = CampaignRow & { body: string }

export function CampaignView({ id }: { id: number }) {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState("")
  const [busy, setBusy] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  const url = `/api/promotions/campaigns/${id}`
  const head = useQuery({ queryKey: ["promo-campaign", id], queryFn: () => api<Campaign>(url) })
  const params = useMemo(() => ({ status }), [status])
  const list = usePagedList<RecipientRow>(url, page, params)
  const c = head.data
  const today = todayIST()
  const expired = !!c?.valid_to && c.valid_to < today

  async function log(r: RecipientRow, sent: boolean) {
    setBusy(r.id); setError(null)
    try {
      await sendJson(`${url}/log`, "POST", { recipient_id: r.id, sent })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["promo-campaign", id] }),
        queryClient.invalidateQueries({ queryKey: [url] }),
      ])
      for (const k of ["/api/promotions/campaigns", "/api/activities", "promo-history"]) void queryClient.invalidateQueries({ queryKey: [k] })
    } catch (e) {
      setError(sent ? `The email to ${r.client_name} was not logged: ${errText(e)} If you sent it, press "Mark sent".` : errText(e))
    } finally { setBusy(null) }
  }

  /** Opens the user's mail app; the first opening is logged as sent. */
  function open(r: RecipientRow, camp: Campaign) {
    window.location.href = mailtoLink(camp.subject, camp.body, r, {
      sheet_title: camp.sheet_title, valid_to: camp.valid_to, sender: camp.sender_name ?? "",
    })
    if (r.status === "PENDING") void log(r, true)
  }

  async function followUp(r: RecipientRow, patch: Record<string, unknown>) {
    try {
      await sendJson(`/api/activities/${r.activity_id}`, "PATCH", patch)
      await queryClient.invalidateQueries({ queryKey: [url] })
      void queryClient.invalidateQueries({ queryKey: ["/api/activities"] })
      void queryClient.invalidateQueries({ queryKey: ["promo-history"] })
    } catch (e) { setError(errText(e)) }
  }

  if (head.error) return <div className="mx-auto max-w-6xl p-6"><Notice tone="error">{errText(head.error)}</Notice></div>
  if (!c) return <p className="p-10 text-center text-sm text-muted-foreground">Loading...</p>

  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <FastLink href="/promotions?tab=emails" className="text-xs text-muted-foreground hover:text-foreground">Sent emails</FastLink>
          <h1 className="text-xl font-semibold text-foreground">{c.sheet_title}</h1>
          <p className="text-sm text-muted-foreground">{fmtDate(c.created_at)} by {c.sender_name || "-"} | Rates valid until {fmtDate(c.valid_to)}</p>
        </div>
        <Button variant="outline" asChild><a href={`${url}?pdf=1`} download><Download className="h-4 w-4" /> Download PDF</a></Button>
      </div>

      <Notice>{c.sent} of {c.total} sent. Press Send to open each email in your mail app, attach the PDF there and send it. Sales Bridge logs it against the client.</Notice>
      {expired && c.sent < c.total && <Notice tone="warn">These rates have expired. Create an updated rate sheet before sending more.</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      <details className="rounded-lg border border-border px-4 py-3 text-sm">
        <summary className="cursor-pointer font-medium">Email text</summary>
        <p className="mt-3 font-medium">{c.subject}</p>
        <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{c.body}</p>
      </details>

      <div className="flex flex-wrap items-center gap-3">
        <select aria-label="Filter by email status" className={selectCls} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
          <option value="">All recipients ({c.total})</option>
          <option value="PENDING">Not sent</option><option value="SENT">Sent</option>
        </select>
        <p className="text-xs text-muted-foreground">Sent means the email was opened in your mail app. If you closed it without sending, press Not sent.</p>
      </div>
      {list.error && <Notice tone="error">{list.error}</Notice>}
      <div className={cn("overflow-x-auto rounded-lg border border-border")}>
        <table className="w-full text-sm">
          <thead><tr className="border-b border-border bg-muted/50">
            <th className={th}>Company</th><th className={th}>Contact</th><th className={th}>Email</th><th className={th}>Email status</th>
            <th className={th}>Follow-up status</th><th className={th}>Reminder</th><th className={th}>Last call / visit since</th><th />
          </tr></thead>
          <tbody>
            {list.rows.map((r) => {
              const overdue = !!r.reminder_date && !r.reminder_done && r.reminder_date < today
              return (
                <tr key={r.id} className="border-b border-border last:border-0">
                  <td className={td}>
                    {r.contact_id ? <FastLink href={`/contacts/${r.contact_id}`} className="font-medium text-blue-600 hover:underline">{r.client_name}</FastLink> : r.client_name}
                    {r.lead_id && <span className="ml-1.5 text-xs text-muted-foreground">Lead</span>}
                  </td>
                  <td className={cn(td, "whitespace-nowrap")}>{[r.title, r.contact_person].filter(Boolean).join(" ") || "-"}</td>
                  <td className={cn(td, "text-muted-foreground")}>{r.email}</td>
                  <td className={td}>
                    {r.status === "SENT" ? <><Badge variant="success">Sent</Badge><span className="ml-1.5 whitespace-nowrap text-xs text-muted-foreground">{fmtDate(r.sent_at)}</span></> : <Badge variant="outline">Not sent</Badge>}
                  </td>
                  <td className={td}>
                    {r.activity_id ? (
                      <select aria-label={`Follow-up status for ${r.client_name}`} className={cn(selectCls, "h-8")} value={r.follow_status ?? ""} onChange={(e) => followUp(r, { status: e.target.value })}>
                        {ACTIVITY_STATUSES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
                      </select>
                    ) : "-"}
                  </td>
                  <td className={cn(td, "whitespace-nowrap")}>
                    {r.activity_id && r.reminder_date ? (
                      <label className={cn("flex items-center gap-1.5", overdue && "text-red-600")}>
                        <input type="checkbox" aria-label={`Follow-up done for ${r.client_name}`} checked={!!r.reminder_done} onChange={(e) => followUp(r, { reminder_done: e.target.checked })} />
                        {fmtDate(r.reminder_date)}{r.reminder_done ? " done" : overdue ? " overdue" : ""}
                      </label>
                    ) : "-"}
                  </td>
                  <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>{fmtDate(r.last_activity)}</td>
                  <td className={cn(td, "whitespace-nowrap text-right")}>
                    <Button size="sm" variant={r.status === "SENT" ? "outline" : "default"} disabled={busy !== null || (expired && r.status !== "SENT")} onClick={() => open(r, c)}><Mail className="h-3.5 w-3.5" /> {r.status === "SENT" ? "Open again" : "Send"}</Button>
                    <button type="button" disabled={busy !== null} onClick={() => log(r, r.status !== "SENT")} className="ml-2 text-xs text-muted-foreground hover:text-foreground hover:underline">{r.status === "SENT" ? "Not sent" : "Mark sent"}</button>
                  </td>
                </tr>
              )
            })}
            {!list.rows.length && <tr><td colSpan={8} className="py-6 text-center text-sm text-muted-foreground">{list.isLoading ? "Loading..." : "No recipients with this status."}</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager page={page} totalPages={list.totalPages} onPage={setPage} />
    </div>
  )
}
