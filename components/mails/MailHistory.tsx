"use client"

import { useQuery } from "@tanstack/react-query"
import { api, errText } from "@/components/ui/page-kit"
import type { MailRow } from "@/lib/mails"
import { mailDate } from "./MailLog"

/** Mails sent to one contact or sales lead. */
export function MailHistory({ contactId, leadId }: { contactId?: string; leadId?: string }) {
  const qs = contactId ? `contact_id=${contactId}` : `lead_id=${leadId}`
  const { data, error } = useQuery({
    queryKey: ["mail-history", qs],
    queryFn: () => api<{ data: MailRow[]; total: number }>(`/api/mails?${qs}`),
  })
  if (error) return <p className="py-2 text-xs text-destructive">{errText(error)}</p>
  if (!data) return <p className="py-2 text-xs text-muted-foreground">Loading...</p>
  if (!data.data.length) return <p className="py-2 text-xs text-muted-foreground">No mails sent yet.</p>
  return (
    <div className="divide-y divide-border/50">
      {data.data.map((m) => (
        <details key={m.id} className="py-2 text-xs">
          <summary className="cursor-pointer">
            <span className="font-medium text-foreground">{m.subject}</span>
            <span className="ml-2 text-muted-foreground">{mailDate(m.created_at)} by {m.sender_name || m.sender_email}</span>
          </summary>
          <p className="mt-1.5 text-muted-foreground">To: {m.recipients.map((r) => r.email).join(", ")}</p>
          <p className="mt-1.5 whitespace-pre-wrap break-words text-foreground">{m.body}</p>
        </details>
      ))}
      {data.total > data.data.length && <p className="py-2 text-xs text-muted-foreground">Showing the latest {data.data.length} of {data.total}.</p>}
    </div>
  )
}
