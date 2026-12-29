"use client"

import { useQuery } from "@tanstack/react-query"
import { FastLink } from "@/components/ui/fast-link"
import { ACTIVITY_STATUS_MAP } from "@/lib/constants/activities"
import { fmtDate } from "@/lib/promotions"
import { api, errText } from "./shared"

interface Row {
  id: number; campaign_id: number; sheet_title: string; email: string; sent_at: string
  follow_status: string | null; reminder_date: string | null; reminder_done: boolean | null
}

/** Rate sheets this contact or lead has been emailed, with follow-up status. */
export function PromotionHistory({ contactId, leadId }: { contactId?: string; leadId?: string }) {
  const qs = contactId ? `contact_id=${contactId}` : `lead_id=${leadId}`
  const { data, error } = useQuery({
    queryKey: ["promo-history", qs],
    queryFn: () => api<Row[]>(`/api/promotions/history?${qs}`),
  })
  if (error) return <p className="py-2 text-xs text-destructive">{errText(error)}</p>
  if (!data) return <p className="py-2 text-xs text-muted-foreground">Loading...</p>
  if (!data.length) return <p className="py-2 text-xs text-muted-foreground">No rate sheets emailed yet.</p>
  return (
    <div className="divide-y divide-border/50">
      {data.map((r) => (
        <div key={r.id} className="space-y-0.5 py-2 text-xs">
          <div className="flex items-center gap-2">
            <FastLink href={`/promotions/campaigns/${r.campaign_id}`} className="truncate font-medium text-blue-600 hover:underline">{r.sheet_title}</FastLink>
            <span className="ml-auto shrink-0 text-muted-foreground">{fmtDate(r.sent_at)}</span>
          </div>
          <p className="text-muted-foreground">
            {r.email}
            {r.follow_status && ` · ${ACTIVITY_STATUS_MAP[r.follow_status]?.label ?? r.follow_status}`}
            {r.reminder_date && ` · follow-up ${fmtDate(r.reminder_date)}${r.reminder_done ? " (done)" : ""}`}
          </p>
        </div>
      ))}
    </div>
  )
}
