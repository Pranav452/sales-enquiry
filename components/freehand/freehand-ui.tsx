"use client"

// Shared presentational helpers for the Freehand Shipment Tracker.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import * as Dialog from "@radix-ui/react-dialog"
import { ChevronLeft, ChevronRight, Loader2, X } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  FH_SECTIONS,
  FH_SHIPMENT_STATUS_LABEL,
  formatDueAt,
  dueRelativeLabel,
  isDueSoon,
  isOverdue,
  istNow,
  type FhItemStatus,
} from "@/lib/constants/freehand"

/** Trimmed string or "". */
export const str = (v: string | null | undefined) => (v ?? "").trim()

export const SECTION_TITLE: Record<string, string> = Object.fromEntries(FH_SECTIONS.map((s) => [s.key, s.title]))

/** "NHAVA SHEVA → ROTTERDAM", or one end, or "". */
export function routeText(pol: string | null | undefined, pod: string | null | undefined): string {
  const a = str(pol)
  const b = str(pod)
  if (a && b) return `${a} → ${b}`
  if (b) return `To ${b}`
  if (a) return `From ${a}`
  return ""
}

/** "MSC ANNA / 045W" */
export function vesselText(vessel: string | null | undefined, voyage: string | null | undefined): string {
  return [str(vessel), str(voyage)].filter(Boolean).join(" / ")
}

/**
 * Current IST time ('YYYY-MM-DD HH:mm'), re-read every minute so
 * "3h left" / "5h overdue" labels stay current on a page left open.
 */
export function useIstNow(intervalMs = 60_000): string {
  const [now, setNow] = useState(istNow)
  useEffect(() => {
    const t = setInterval(() => setNow(istNow()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}

// ─── Status tones ──────────────────────────────────────────────

export const ITEM_STATUS_TONE: Record<FhItemStatus, { pill: string; dot: string }> = {
  PENDING: {
    pill: "border-border bg-background text-foreground",
    dot: "bg-muted-foreground/50",
  },
  IN_PROGRESS: {
    pill: "border-blue-300! bg-blue-50 text-blue-700 dark:border-blue-800! dark:bg-blue-950 dark:text-blue-300",
    dot: "bg-blue-500",
  },
  COMPLETED: {
    pill: "border-green-300! bg-green-50 text-green-700 dark:border-green-800! dark:bg-green-950 dark:text-green-300",
    dot: "bg-green-600",
  },
  NA: {
    pill: "border-border bg-muted text-muted-foreground",
    dot: "bg-muted-foreground/25",
  },
}

const SHIPMENT_TONE: Record<string, string> = {
  ONGOING: "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
  COMPLETED: "bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-300",
  CANCELLED: "bg-muted text-muted-foreground",
}

export function ShipmentStatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium leading-none",
        SHIPMENT_TONE[status] ?? SHIPMENT_TONE.CANCELLED,
        className,
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
      {FH_SHIPMENT_STATUS_LABEL[status] ?? status}
    </span>
  )
}

/** Red for overdue, amber for due within 48h. */
export const OVERDUE_TEXT = "text-red-600 dark:text-red-400"
export const SOON_TEXT = "text-amber-700 dark:text-amber-400"

export type DueState = "overdue" | "soon" | "later" | "none"

export function dueState(item: { status: string; due_at: string | null }, now: string): DueState {
  if (!item.due_at) return "none"
  if (isOverdue(item, now)) return "overdue"
  if (isDueSoon(item, now)) return "soon"
  return "later"
}

/** Deadline + relative label, coloured by urgency. Closed items show the date only. */
export function DueText({ dueAt, status, now, className, compact }: {
  dueAt: string | null
  status: string
  now: string
  className?: string
  /** One line instead of date over relative label. */
  compact?: boolean
}) {
  if (!dueAt) return <span className={cn("text-muted-foreground", className)}>—</span>
  const state = dueState({ status, due_at: dueAt }, now)
  const open = state !== "none" && status !== "COMPLETED" && status !== "NA"
  return (
    <span className={cn(compact ? "inline-flex flex-wrap items-baseline gap-x-1.5" : "flex flex-col", className)}>
      <span className="whitespace-nowrap text-foreground">{formatDueAt(dueAt)}</span>
      {open && (
        <span
          className={cn(
            "whitespace-nowrap text-xs",
            state === "overdue" ? cn("font-medium", OVERDUE_TEXT) : state === "soon" ? cn("font-medium", SOON_TEXT) : "text-muted-foreground",
          )}
        >
          {dueRelativeLabel(dueAt, now)}
        </span>
      )}
    </span>
  )
}

// ─── Progress ──────────────────────────────────────────────────

export function ProgressBar({ done, total, className, showLabel = true }: {
  done: number
  total: number
  className?: string
  showLabel?: boolean
}) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-label={`${done} of ${total} activities done`}
        className="h-1.5 min-w-12 flex-1 overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn("h-full rounded-full", pct === 100 ? "bg-green-600" : "bg-primary")}
          style={{ width: `${pct}%` }}
        />
      </div>
      {showLabel && (
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
          {done}/{total}
        </span>
      )}
    </div>
  )
}

// ─── Filter chips ──────────────────────────────────────────────

export interface ChipOption<V extends string> {
  value: V
  label: string
  count?: number | null
  tone?: "danger" | "warning"
}

export function FilterChips<V extends string>({ options, value, onChange, label }: {
  options: ChipOption<V>[]
  value: V
  onChange: (v: V) => void
  label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {options.map((o) => {
        const active = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "border-primary! bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            {o.label}
            {o.count != null && (
              <span
                className={cn(
                  "min-w-5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums",
                  active
                    ? "bg-primary-foreground/20 text-primary-foreground"
                    : o.tone === "danger" && o.count > 0
                      ? "bg-red-100 text-red-700 dark:bg-red-500/25 dark:text-red-300"
                      : o.tone === "warning" && o.count > 0
                        ? "bg-amber-100 text-amber-800 dark:bg-amber-500/25 dark:text-amber-300"
                        : "bg-muted text-muted-foreground",
                )}
              >
                {o.count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

// ─── Pager ─────────────────────────────────────────────────────

export function Pager({ page, totalPages, total, pageSize, onPage, busy }: {
  page: number
  totalPages: number
  total: number
  pageSize: number
  onPage: (p: number) => void
  busy?: boolean
}) {
  if (total === 0) return null
  const from = (page - 1) * pageSize + 1
  const to = Math.min(total, page * pageSize)
  const btn =
    "inline-flex h-8 w-8 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
  return (
    <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
      <span className="flex items-center gap-2 tabular-nums">
        {from}–{to} of {total}
        {busy && <Loader2 className="h-3 w-3 animate-spin" aria-label="Loading" />}
      </span>
      {totalPages > 1 && (
        <div className="flex items-center gap-1.5">
          <button type="button" className={btn} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="px-1 tabular-nums">
            {page} / {totalPages}
          </span>
          <button type="button" className={btn} disabled={page >= totalPages} onClick={() => onPage(page + 1)} aria-label="Next page">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  )
}

// ─── Flash message ─────────────────────────────────────────────

export interface Flash { text: string; tone: "success" | "error" }

export function useFlash() {
  const [flash, setFlash] = useState<Flash | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const show = useCallback((text: string, tone: Flash["tone"] = "success") => {
    if (timer.current) clearTimeout(timer.current)
    setFlash({ text, tone })
    timer.current = setTimeout(() => setFlash(null), tone === "error" ? 6000 : 3500)
  }, [])
  return { flash, show, clear: () => setFlash(null) }
}

export function FlashToast({ flash, onClose }: { flash: Flash | null; onClose: () => void }) {
  if (!flash) return null
  return (
    <div
      role={flash.tone === "error" ? "alert" : "status"}
      className={cn(
        "fixed left-1/2 top-16 z-60 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 items-start gap-3 rounded-lg border px-4 py-2.5 text-sm shadow-md",
        flash.tone === "success"
          ? "border-green-300! bg-green-50 text-green-700 dark:border-green-800! dark:bg-green-950 dark:text-green-300"
          : "border-red-300! bg-red-50 text-red-700 dark:border-red-800! dark:bg-red-950 dark:text-red-300",
      )}
    >
      <span className="min-w-0">{flash.text}</span>
      <button type="button" onClick={onClose} aria-label="Dismiss" className="-mr-1 shrink-0 rounded p-0.5 opacity-70 hover:opacity-100">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}

// ─── Confirm dialog ────────────────────────────────────────────

export function ConfirmDialog({ open, title, body, confirmLabel, destructive, busy, onConfirm, onOpenChange }: {
  open: boolean
  title: string
  body: ReactNode
  confirmLabel: string
  destructive?: boolean
  busy?: boolean
  onConfirm: () => void
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-card p-5 shadow-xl focus:outline-none">
          <Dialog.Title className="text-base font-semibold text-foreground">{title}</Dialog.Title>
          <Dialog.Description asChild>
            <div className="mt-2 text-sm text-muted-foreground">{body}</div>
          </Dialog.Description>
          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close asChild>
              <button
                type="button"
                className="inline-flex h-9 items-center rounded-md border border-border px-4 text-sm font-medium hover:bg-accent"
              >
                Keep it
              </button>
            </Dialog.Close>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className={cn(
                "inline-flex h-9 items-center gap-2 rounded-md px-4 text-sm font-medium disabled:opacity-60",
                destructive
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : "bg-primary text-primary-foreground hover:bg-primary/90",
              )}
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {confirmLabel}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

// ─── Form bits ─────────────────────────────────────────────────

export const fieldLabel = "block text-xs font-medium text-muted-foreground"

/** Native <select> styled like <Input>. */
export const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-[hsl(var(--input-bg))] px-2.5 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"

export const textareaClass =
  "flex w-full rounded-md border border-input bg-[hsl(var(--input-bg))] px-3 py-2 text-sm text-foreground shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"

/**
 * Local draft for an input bound to a server value. Once the user types into the
 * focused field the draft is theirs; otherwise it follows the server value (e.g. a
 * done_date the server filled in, or a rollback after a failed save).
 * `dirty` = edited since the field was last focused; only then should blur save.
 */
export function useDraft<T>(value: T) {
  const [draft, setDraftState] = useState(value)
  const [synced, setSynced] = useState(value)
  const [focused, setFocused] = useState(false)
  const [dirty, setDirty] = useState(false)
  if (!Object.is(value, synced)) {
    setSynced(value)
    if (!focused || !dirty) setDraftState(value)
  }
  return {
    draft,
    dirty,
    setDraft: (v: T) => {
      setDraftState(v)
      setDirty(true)
    },
    focusProps: {
      onFocus: () => {
        setFocused(true)
        setDirty(false)
      },
      onBlur: () => setFocused(false),
    },
    /** Snap the draft back to the server value. */
    reset: () => {
      setDraftState(value)
      setDirty(false)
    },
  }
}
