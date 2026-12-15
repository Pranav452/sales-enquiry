"use client"

import { useEffect, useRef, useState } from "react"
import { AlertTriangle, Clock, History, Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { Input } from "@/components/ui/input"
import {
  completedLate,
  dueAtToInput,
  dueRelativeLabel,
  inputToDueAt,
  isItemOpen,
  type FhItemDef,
  type FhItemStatus,
} from "@/lib/constants/freehand"
import type { FhChecklistItem, FhItemPatch, FhUser } from "@/lib/types/freehand"
import { OVERDUE_TEXT, SOON_TEXT, dueState, fieldLabel, selectClass, textareaClass, useDraft } from "./freehand-ui"
import { StatusSelect, StatusToggle } from "./StatusSelect"

const yearOk = (v: string) => {
  const y = Number(v.slice(0, 4))
  return y >= 2000 && y <= 2100
}
const isFullDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && yearOk(v)
const isFullDateTime = (v: string) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) && yearOk(v)

/**
 * Date / datetime input bound to a server value. Complete values save after a
 * short pause (so picking from the calendar saves without leaving the field);
 * clearing or half-typed values only save when the field loses focus.
 */
function useCommitInput(serverValue: string, isComplete: (v: string) => boolean, commit: (v: string) => void) {
  const d = useDraft(serverValue)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  const stop = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }

  return {
    value: d.draft,
    onFocus: d.focusProps.onFocus,
    onChange: (v: string) => {
      d.setDraft(v)
      stop()
      if (v && isComplete(v) && v !== serverValue) timer.current = setTimeout(() => { timer.current = null; commit(v) }, 700)
    },
    onBlur: () => {
      d.focusProps.onBlur()
      stop()
      if (!d.dirty) return // nothing typed since focus — never overwrite with a stale draft
      const v = d.draft
      if (v === serverValue) return
      if (v === "" || isComplete(v)) {
        if (v !== serverValue) commit(v)
      } else {
        d.reset() // half-typed: snap back to the saved value
      }
    },
  }
}

export function ItemRow({ item, def, now, users, usersLoading, readOnly, onPatch }: {
  item: FhChecklistItem
  def: FhItemDef
  now: string
  users: FhUser[] | undefined
  usersLoading: boolean
  readOnly: boolean
  onPatch: (patch: FhItemPatch) => Promise<boolean>
}) {
  const [saving, setSaving] = useState(0)
  const idBase = `fh-${item.id}`

  async function save(patch: FhItemPatch) {
    setSaving((n) => n + 1)
    try {
      await onPatch(patch)
    } finally {
      setSaving((n) => n - 1)
    }
  }

  const setStatus = (status: FhItemStatus) => { if (status !== item.status) void save({ status }) }

  const done = useCommitInput(item.done_date ?? "", isFullDate, (v) => {
    // A completion date on an open activity means it is done.
    void save(v && isItemOpen(item.status) ? { done_date: v, status: "COMPLETED" } : { done_date: v || null })
  })
  const due = useCommitInput(dueAtToInput(item.due_at), isFullDateTime, (v) => { void save({ due_at: inputToDueAt(v) }) })

  const remarks = useDraft(item.remarks ?? "")
  function commitRemarks() {
    remarks.focusProps.onBlur()
    if (!remarks.dirty) return
    const next = remarks.draft.trim()
    if (next === (item.remarks ?? "").trim()) return
    void save({ remarks: next || null })
  }

  function setAssignee(id: string) {
    if (id === (item.assigned_to_id ?? "")) return
    const u = users?.find((x) => x.id === id)
    void save(id ? { assigned_to_id: id, assigned_to_name: u?.name ?? null } : { assigned_to_id: null, assigned_to_name: null })
  }
  const assigneeMissing = !!item.assigned_to_id && !users?.some((u) => u.id === item.assigned_to_id)

  const state = dueState(item, now)
  const late = completedLate(item)
  const open = isItemOpen(item.status)

  return (
    <div
      id={`item-${def.key}`}
      className={cn(
        "relative scroll-mt-4 border-t border-border px-4 py-4 first:border-t-0 md:scroll-mt-48",
        state === "overdue" && "bg-red-50/70 dark:bg-red-950/25",
        state === "soon" && "bg-amber-50/70 dark:bg-amber-950/20",
      )}
    >
      {(state === "overdue" || state === "soon") && (
        <span
          aria-hidden
          className={cn("absolute inset-y-0 left-0 w-1", state === "overdue" ? "bg-red-500" : "bg-amber-500")}
        />
      )}

      <div className="flex items-start gap-3">
        <div className="pt-1.5">
          <StatusToggle value={item.status} onChange={setStatus} disabled={readOnly} itemLabel={def.label} />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
            <div className="min-w-0 pt-1">
              <p className={cn("text-sm font-medium leading-snug", item.status === "NA" ? "text-muted-foreground" : "text-foreground")}>
                {def.label}
                {saving > 0 && <Loader2 className="ml-2 inline h-3.5 w-3.5 animate-spin text-muted-foreground" aria-label="Saving" />}
              </p>
              {open && item.due_at && state !== "none" && (
                <p
                  className={cn(
                    "mt-0.5 flex items-center gap-1 text-xs",
                    state === "overdue" ? cn("font-semibold", OVERDUE_TEXT) : state === "soon" ? cn("font-semibold", SOON_TEXT) : "text-muted-foreground",
                  )}
                >
                  {state === "overdue" ? <AlertTriangle className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                  {dueRelativeLabel(item.due_at, now)}
                  {def.cutoff && <span className="font-normal opacity-80">· {def.cutoff}</span>}
                </p>
              )}
              {late && (
                <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                  <History className="h-3 w-3" />
                  Completed late
                </p>
              )}
            </div>
            <StatusSelect
              value={item.status}
              onChange={setStatus}
              disabled={readOnly}
              label={`Status of ${def.label}`}
              className="w-36"
            />
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[150px_200px_170px_minmax(0,1fr)]">
            <div className="space-y-1.5">
              <label htmlFor={`${idBase}-done`} className={fieldLabel}>{def.dateLabel}</label>
              <Input
                id={`${idBase}-done`}
                type="date"
                value={done.value}
                disabled={readOnly}
                onFocus={done.onFocus}
                onChange={(e) => done.onChange(e.target.value)}
                onBlur={done.onBlur}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${idBase}-due`} className={cn(fieldLabel, def.cutoff && "text-foreground")}>
                {def.cutoff ?? "Due by"}
              </label>
              <Input
                id={`${idBase}-due`}
                type="datetime-local"
                value={due.value}
                disabled={readOnly}
                onFocus={due.onFocus}
                onChange={(e) => due.onChange(e.target.value)}
                onBlur={due.onBlur}
                className={cn(
                  open && state === "overdue" && "border-red-400! dark:border-red-700!",
                  open && state === "soon" && "border-amber-400! dark:border-amber-700!",
                )}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${idBase}-who`} className={fieldLabel}>Responsible</label>
              <select
                id={`${idBase}-who`}
                value={item.assigned_to_id ?? ""}
                disabled={readOnly}
                onChange={(e) => setAssignee(e.target.value)}
                className={selectClass}
              >
                <option value="">{usersLoading && !item.assigned_to_id ? "Loading..." : "Unassigned"}</option>
                {assigneeMissing && (
                  <option value={item.assigned_to_id ?? ""}>{item.assigned_to_name || "Assigned user"}</option>
                )}
                {(users ?? []).map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2 lg:col-span-3 xl:col-span-1">
              <label htmlFor={`${idBase}-rem`} className={fieldLabel}>Remarks</label>
              <textarea
                id={`${idBase}-rem`}
                rows={1}
                maxLength={1000}
                value={remarks.draft}
                disabled={readOnly}
                placeholder={readOnly ? "" : "Add a remark"}
                onFocus={remarks.focusProps.onFocus}
                onChange={(e) => remarks.setDraft(e.target.value)}
                onBlur={commitRemarks}
                className={cn(textareaClass, "field-sizing-content max-h-40 min-h-9 resize-y py-1.5")}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
