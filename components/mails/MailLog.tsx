"use client"

import { Fragment, useMemo, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { ChevronDown, ChevronRight } from "lucide-react"
import { FastLink } from "@/components/ui/fast-link"
import { Input } from "@/components/ui/input"
import { api, errText, Notice, Pager, td, th } from "@/components/ui/page-kit"
import { useDebounced, usePagedList } from "@/lib/hooks/usePagedList"
import { cn } from "@/lib/utils"
import type { MailRow } from "@/lib/mails"

export const mailDate = (d: string) => new Date(d).toLocaleString("en-GB", {
  day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata",
})

export function MailLog() {
  const queryClient = useQueryClient()
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const dq = useDebounced(q.trim())
  const params = useMemo(() => ({ q: dq }), [dq])
  const list = usePagedList<MailRow>("/api/mails", page, params)

  async function remove(m: MailRow) {
    if (!confirm(`Remove "${m.subject}" from the log? Do this only if the mail was never sent.`)) return
    setError(null)
    try {
      await api(`/api/mails/${m.id}`, { method: "DELETE" })
      void queryClient.invalidateQueries({ queryKey: ["mail-history"] })
      await list.invalidate()
    } catch (e) { setError(errText(e)) }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Mails</h1>
          <p className="text-sm text-muted-foreground">Every mail written here, and who it went to</p>
        </div>
        <FastLink href="/mails/new" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700">New Mail</FastLink>
      </div>
      <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} placeholder="Search client, email or subject..." aria-label="Search mails" className="max-w-xs" />
      {(error ?? list.error) && <Notice tone="error">{error ?? list.error}</Notice>}
      {list.isLoading ? <p className="py-8 text-center text-sm text-muted-foreground">Loading...</p>
        : !list.rows.length ? !list.error && <p className="py-8 text-center text-sm text-muted-foreground">{dq ? "No matching mails." : "No mails yet."}</p>
        : (
          <div className={cn("overflow-x-auto rounded-lg border border-border", list.isFetching && "opacity-60")}>
            <table className="w-full text-sm">
              <thead><tr className="border-b border-border bg-muted/50"><th className="w-8" /><th className={th}>Date</th><th className={th}>From</th><th className={th}>To</th><th className={th}>Subject</th></tr></thead>
              <tbody>
                {list.rows.map((m) => {
                  const isOpen = open === m.id
                  return (
                    <Fragment key={m.id}>
                      <tr className="cursor-pointer border-b border-border last:border-0 hover:bg-accent/30" onClick={() => setOpen(isOpen ? null : m.id)}>
                        <td className="pl-2"><button type="button" aria-expanded={isOpen} aria-label={`${isOpen ? "Hide" : "Show"} ${m.subject}`} className="rounded p-1 text-muted-foreground">{isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</button></td>
                        <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>{mailDate(m.created_at)}</td>
                        <td className={cn(td, "whitespace-nowrap")}>{m.sender_name || m.sender_email}</td>
                        <td className={td}>{m.recipients[0]?.client_name || m.recipients[0]?.email}{m.recipients.length > 1 && <span className="ml-1.5 text-xs text-muted-foreground">+{m.recipients.length - 1} more</span>}</td>
                        <td className={cn(td, "font-medium")}>{m.subject}</td>
                      </tr>
                      {isOpen && (
                        <tr className="border-b border-border bg-muted/20 last:border-0">
                          <td />
                          <td colSpan={4} className="space-y-3 px-2 py-3">
                            <ul className="space-y-0.5 text-xs text-muted-foreground">
                              {m.recipients.map((r) => (
                                <li key={r.email}>
                                  {r.client_name && <span className="mr-1.5 text-foreground">{r.client_name}</span>}{r.email}
                                  {r.contact_id && <FastLink href={`/contacts/${r.contact_id}`} className="ml-2 text-blue-600 hover:underline">Contact</FastLink>}
                                  {r.lead_id && <span className="ml-2">Sales lead linked</span>}
                                </li>
                              ))}
                            </ul>
                            <p className="whitespace-pre-wrap break-words">{m.body}</p>
                            <button type="button" onClick={() => remove(m)} className="text-xs text-muted-foreground hover:text-destructive hover:underline">Not sent? Remove from log</button>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      <Pager page={page} totalPages={list.totalPages} onPage={setPage} />
    </div>
  )
}
