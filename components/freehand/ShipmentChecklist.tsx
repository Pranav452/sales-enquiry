"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { AlertTriangle, ArrowLeft, Ban, Clock, Link2, Loader2, RotateCcw, SearchX, Trash2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { FastLink } from "@/components/ui/fast-link"
import { useUser } from "@/components/layout/UserContext"
import {
  FH_ITEMS,
  FH_ITEM_MAP,
  FH_SECTIONS,
  formatFhDate,
  isItemOpen,
  type FhItemDef,
} from "@/lib/constants/freehand"
import type { FhChecklistItem, FhItemPatch, FhShipmentDetail } from "@/lib/types/freehand"
import {
  errMsg,
  useDeleteShipment,
  useFhShipment,
  useFhUsers,
  usePatchItem,
  usePatchShipment,
  type FhHeaderPatch,
} from "./freehand-queries"
import {
  ConfirmDialog,
  DueText,
  FlashToast,
  ProgressBar,
  ShipmentStatusBadge,
  dueState,
  routeText,
  str,
  textareaClass,
  useDraft,
  useFlash,
  useIstNow,
  vesselText,
} from "./freehand-ui"
import { HeaderFields, SectionCard, type HeaderField } from "./SectionCard"
import { ChecklistSkeleton } from "./skeletons"

const PARTY_FIELDS: HeaderField[] = [
  { key: "shipper", label: "Shipper", type: "text" },
  { key: "consignee", label: "Consignee", type: "text" },
  { key: "sales_person", label: "Sales person", type: "person" },
  { key: "branch", label: "Branch", type: "branch" },
  { key: "job_no", label: "Job number", type: "text" },
]

const HIGHLIGHT = ["ring-2", "ring-inset", "ring-primary"]

// ─── Aside cards ───────────────────────────────────────────────

function NotesCard({ notes, readOnly, onSave }: {
  notes: string | null
  readOnly: boolean
  onSave: (patch: FhHeaderPatch) => Promise<boolean>
}) {
  const d = useDraft(notes ?? "")
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  async function commit() {
    d.focusProps.onBlur()
    if (!d.dirty) return
    const next = d.draft.trim()
    if (next === (notes ?? "").trim()) return
    setSaving(true)
    const ok = await onSave({ notes: next || null })
    setSaving(false)
    setSaved(ok)
  }

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold text-foreground">
          <label htmlFor="fh-notes">Shipment notes</label>
        </h2>
        <span className="text-xs text-muted-foreground" aria-live="polite">
          {saving ? (
            <span className="inline-flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" /> Saving</span>
          ) : saved ? "Saved" : ""}
        </span>
      </div>
      <div className="p-4">
        <textarea
          id="fh-notes"
          rows={4}
          maxLength={1000}
          value={d.draft}
          disabled={readOnly}
          onFocus={() => { d.focusProps.onFocus(); setSaved(false) }}
          onChange={(e) => d.setDraft(e.target.value)}
          onBlur={commit}
          placeholder={readOnly ? "No notes" : "Anything the team should know. Saves when you click away."}
          className={cn(textareaClass, "field-sizing-content min-h-24 resize-y")}
        />
      </div>
    </section>
  )
}

function SectionNav({ groups, now }: {
  groups: { section: (typeof FH_SECTIONS)[number]; items: { def: FhItemDef; item: FhChecklistItem }[] }[]
  now: string
}) {
  return (
    <nav aria-label="Sections" className="hidden overflow-hidden rounded-xl border border-border bg-card shadow-sm lg:block">
      <h2 className="border-b border-border px-4 py-3 text-sm font-semibold text-foreground">Sections</h2>
      <ul className="py-1.5">
        {groups.map(({ section, items }) => {
          const done = items.filter(({ item }) => !isItemOpen(item.status)).length
          const overdue = items.some(({ item }) => dueState(item, now) === "overdue")
          const soon = !overdue && items.some(({ item }) => dueState(item, now) === "soon")
          return (
            <li key={section.key}>
              <a
                href={`#section-${section.key}`}
                className="flex items-center gap-2.5 px-4 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <span
                  className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold",
                    done === items.length && items.length > 0 ? "bg-green-600 text-white" : "bg-muted text-muted-foreground",
                  )}
                >
                  {section.no}
                </span>
                <span className="min-w-0 flex-1 truncate">{section.title}</span>
                {(overdue || soon) && (
                  <span className={cn("h-2 w-2 shrink-0 rounded-full", overdue ? "bg-red-500" : "bg-amber-500")} aria-label={overdue ? "Has overdue activities" : "Has cut-offs due soon"} />
                )}
                <span className="shrink-0 text-xs tabular-nums">{done}/{items.length}</span>
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

function MetaLine({ s }: { s: FhShipmentDetail }) {
  return (
    <dl className="space-y-1.5 px-4 pb-4 text-xs text-muted-foreground">
      {s.enq_ref_no && (
        <div className="flex items-center gap-1.5">
          <dt className="sr-only">Linked enquiry</dt>
          <Link2 className="h-3 w-3 shrink-0" />
          <dd className="min-w-0 truncate">
            Enquiry{" "}
            {s.enq_id ? (
              <FastLink href={`/enquiry?edit=${s.enq_id}`} className="font-mono text-primary hover:underline">{s.enq_ref_no}</FastLink>
            ) : (
              <span className="font-mono text-foreground">{s.enq_ref_no}</span>
            )}
          </dd>
        </div>
      )}
      {(s.created_by_name || s.created_at) && (
        <div>
          <dt className="sr-only">Created</dt>
          <dd>
            Created{s.created_by_name ? ` by ${s.created_by_name}` : ""}{s.created_at ? ` on ${formatFhDate(s.created_at)}` : ""}
          </dd>
        </div>
      )}
    </dl>
  )
}

// ─── Page body ─────────────────────────────────────────────────

export function ShipmentChecklist({ id }: { id: string }) {
  const user = useUser()
  const router = useRouter()
  const now = useIstNow()
  const { flash, show, clear } = useFlash()

  const query = useFhShipment(id)
  const users = useFhUsers()
  const patchItem = usePatchItem(id)
  const patchShipment = usePatchShipment(id)
  const del = useDeleteShipment(id)
  const [confirm, setConfirm] = useState<"delete" | "cancel" | null>(null)

  const s = query.data

  // Deep link from the task list / bell: /freehand/12#item-SI_SUBMISSION
  const loaded = !!s
  useEffect(() => {
    if (!loaded) return
    const hash = decodeURIComponent(window.location.hash.slice(1))
    const el = hash ? document.getElementById(hash) : null
    if (!el) return
    el.scrollIntoView({ block: "center" })
    el.classList.add(...HIGHLIGHT)
    const t = setTimeout(() => el.classList.remove(...HIGHLIGHT), 2500)
    return () => clearTimeout(t)
  }, [loaded])

  const groups = useMemo(() => {
    const byKey = new Map((s?.items ?? []).map((i) => [i.item_key, i]))
    return FH_SECTIONS.map((section) => ({
      section,
      items: FH_ITEMS.filter((d) => d.section === section.key).flatMap((def) => {
        const item = byKey.get(def.key)
        return item ? [{ def, item }] : []
      }),
    }))
  }, [s?.items])

  if (query.isPending) return <ChecklistSkeleton />

  if (!s) {
    const notFound = /not found/i.test(query.error?.message ?? "")
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-20 text-center">
        <span className="flex h-10 w-10 items-center justify-center rounded-md border border-border text-muted-foreground">
          <SearchX className="h-4 w-4" />
        </span>
        <p className="text-sm font-medium text-foreground">{notFound ? "Shipment not found" : "Could not load this shipment"}</p>
        <p className="text-xs text-muted-foreground">
          {notFound ? "It may have been deleted, or it belongs to someone else." : errMsg(query.error)}
        </p>
        <div className="flex gap-2">
          {!notFound && (
            <Button variant="outline" size="sm" onClick={() => void query.refetch()}>Try again</Button>
          )}
          <Button variant="outline" size="sm" asChild>
            <FastLink href="/freehand">Back to tracker</FastLink>
          </Button>
        </div>
      </div>
    )
  }

  const shipment = s
  const readOnly = shipment.shipment_status === "CANCELLED"
  const items = shipment.items.filter((i) => FH_ITEM_MAP[i.item_key])
  const done = items.filter((i) => !isItemOpen(i.status)).length
  const overdue = items.filter((i) => dueState(i, now) === "overdue").length
  const soon = items.filter((i) => dueState(i, now) === "soon").length
  const nextDue = items
    .filter((i) => isItemOpen(i.status) && i.due_at)
    .sort((a, b) => (a.due_at! < b.due_at! ? -1 : 1))[0]
  const canDelete = user?.role === "admin" || (!!user?.id && shipment.created_by === user.id)

  async function onPatchItem(itemId: string, patch: FhItemPatch): Promise<boolean> {
    const before = shipment.shipment_status
    try {
      const res = await patchItem.mutateAsync({ itemId, patch })
      if (before === "ONGOING" && res.shipment_status === "COMPLETED") {
        show("All activities are closed. Shipment marked completed.")
      } else if (before === "COMPLETED" && res.shipment_status === "ONGOING") {
        show("Activity reopened. Shipment is ongoing again.")
      }
      return true
    } catch (e) {
      show(errMsg(e, "Could not save the change"), "error")
      return false
    }
  }

  async function onSaveHeader(patch: FhHeaderPatch, message?: string): Promise<boolean> {
    try {
      await patchShipment.mutateAsync(patch)
      if (message) show(message)
      return true
    } catch (e) {
      show(errMsg(e, "Could not save"), "error")
      return false
    }
  }

  async function setShipmentStatus(next: "CANCELLED" | "ONGOING") {
    try {
      const res = await patchShipment.mutateAsync({ shipment_status: next })
      setConfirm(null)
      show(
        next === "CANCELLED"
          ? "Shipment cancelled. Reopen it to continue tracking."
          : res.shipment_status === "COMPLETED"
            ? "Shipment reopened. Every activity is already closed, so it shows as completed."
            : "Shipment reopened.",
      )
    } catch (e) {
      show(errMsg(e, "Could not update the shipment"), "error")
    }
  }

  function handleDelete() {
    del.mutate(undefined, {
      onSuccess: () => router.replace("/freehand"),
      onError: (e) => { setConfirm(null); show(errMsg(e, "Could not delete the shipment"), "error") },
    })
  }

  const parties = [str(shipment.shipper), str(shipment.consignee)].filter(Boolean)
  const facts = [
    str(shipment.shipping_line),
    vesselText(shipment.vessel, shipment.voyage),
    shipment.etd ? `ETD ${formatFhDate(shipment.etd)}` : "",
    routeText(shipment.pol, shipment.pod),
  ].filter(Boolean)

  return (
    <div className="min-h-full">
      {/* ── Sticky header ─────────────────────────────────────── */}
      <div className="border-b border-border bg-background md:sticky md:top-0 md:z-20">
        <div className="mx-auto max-w-screen-xl space-y-2.5 px-4 py-3">
          <FastLink href="/freehand" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" />
            Freehand Tracker
          </FastLink>

          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h1 className="truncate text-lg font-semibold leading-tight text-foreground">{shipment.booking_no}</h1>
                <span className="font-mono text-xs text-muted-foreground">{shipment.ref}</span>
                <ShipmentStatusBadge status={shipment.shipment_status} />
              </div>
              {parties.length > 0 && (
                <p className="truncate text-sm text-foreground">{parties.join(" → ")}</p>
              )}
              <p className="truncate text-xs text-muted-foreground">{facts.join(" · ") || "Add vessel and route details in section 1"}</p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {shipment.shipment_status === "ONGOING" && (
                <Button variant="outline" size="sm" onClick={() => setConfirm("cancel")}>
                  <Ban className="h-3.5 w-3.5" />
                  Cancel shipment
                </Button>
              )}
              {shipment.shipment_status === "CANCELLED" && (
                <Button variant="outline" size="sm" disabled={patchShipment.isPending} onClick={() => void setShipmentStatus("ONGOING")}>
                  {patchShipment.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                  Reopen
                </Button>
              )}
              {canDelete && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirm("delete")}
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex w-full max-w-xs items-center gap-2 sm:w-64">
              <ProgressBar done={done} total={items.length} showLabel={false} className="flex-1" />
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {done} of {items.length} done
              </span>
            </div>
            {!readOnly && overdue > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700 dark:bg-red-500/25 dark:text-red-300">
                <AlertTriangle className="h-3 w-3" />
                {overdue} overdue
              </span>
            )}
            {!readOnly && soon > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-500/25 dark:text-amber-300">
                <Clock className="h-3 w-3" />
                {soon} due in 48h
              </span>
            )}
            {!readOnly && nextDue?.due_at && (
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                Next:
                <a href={`#item-${nextDue.item_key}`} className="font-medium text-foreground hover:underline">
                  {FH_ITEM_MAP[nextDue.item_key]?.cutoff ?? FH_ITEM_MAP[nextDue.item_key]?.label}
                </a>
                <DueText dueAt={nextDue.due_at} status={nextDue.status} now={now} compact />
              </span>
            )}
          </div>
        </div>
      </div>

      {readOnly && (
        <div className="mx-auto max-w-screen-xl px-4 pt-4">
          <p className="rounded-lg border border-border bg-muted/50 px-4 py-2.5 text-sm text-muted-foreground">
            This shipment is cancelled, so its checklist is read-only and it no longer appears in tasks or reminders. Reopen it to continue tracking.
          </p>
        </div>
      )}

      {/* ── Body ──────────────────────────────────────────────── */}
      <div className="mx-auto grid max-w-screen-xl items-start gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4">
          {groups.map(({ section, items: sectionItems }) => (
            <SectionCard
              key={section.key}
              section={section}
              shipment={shipment}
              items={sectionItems}
              now={now}
              users={users.data}
              usersLoading={users.isPending}
              readOnly={readOnly}
              onPatchItem={onPatchItem}
              onSaveHeader={(patch) => onSaveHeader(patch, "Section details saved.")}
            />
          ))}
        </div>

        <aside className="min-w-0 space-y-4">
          <SectionNav groups={groups} now={now} />
          <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
            <HeaderFields
              title="Parties and references"
              fields={PARTY_FIELDS}
              idPrefix="fh-party"
              shipment={shipment}
              readOnly={readOnly}
              onSave={(patch) => onSaveHeader(patch, "Shipment details saved.")}
              gridClass="sm:grid-cols-2 lg:grid-cols-1"
            />
            <MetaLine s={shipment} />
          </section>
          <NotesCard notes={shipment.notes} readOnly={readOnly} onSave={(patch) => onSaveHeader(patch)} />
        </aside>
      </div>

      <ConfirmDialog
        open={confirm === "cancel"}
        onOpenChange={(o) => { if (!o) setConfirm(null) }}
        title="Cancel this shipment?"
        body={
          <>
            <span className="font-medium text-foreground">{shipment.booking_no}</span> will stop showing in tasks, cut-off reminders
            and the ongoing list. Nothing is deleted, and you can reopen it later.
          </>
        }
        confirmLabel="Cancel shipment"
        busy={patchShipment.isPending}
        onConfirm={() => void setShipmentStatus("CANCELLED")}
      />
      <ConfirmDialog
        open={confirm === "delete"}
        onOpenChange={(o) => { if (!o) setConfirm(null) }}
        title="Delete this shipment?"
        body={
          <>
            <span className="font-medium text-foreground">{shipment.booking_no}</span> ({shipment.ref}) and its whole checklist,
            dates and remarks will be permanently deleted. This cannot be undone. To stop tracking it but keep the record, cancel it instead.
          </>
        }
        confirmLabel="Delete permanently"
        destructive
        busy={del.isPending}
        onConfirm={handleDelete}
      />

      <FlashToast flash={flash} onClose={clear} />
    </div>
  )
}
