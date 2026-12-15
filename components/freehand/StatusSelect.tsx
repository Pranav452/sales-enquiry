"use client"

import { CheckCircle2, ChevronDown, Circle, CircleDot, MinusCircle } from "lucide-react"
import { cn } from "@/lib/utils"
import { FH_ITEM_STATUSES, FH_ITEM_STATUS_LABEL, isItemOpen, type FhItemStatus } from "@/lib/constants/freehand"
import { ITEM_STATUS_TONE } from "./freehand-ui"

/** Colour-coded status picker (native select: keyboard and mobile friendly). */
export function StatusSelect({ value, onChange, disabled, label, className }: {
  value: FhItemStatus
  onChange: (v: FhItemStatus) => void
  disabled?: boolean
  label: string
  className?: string
}) {
  const tone = ITEM_STATUS_TONE[value] ?? ITEM_STATUS_TONE.PENDING
  return (
    <div className={cn("relative inline-flex", className)}>
      <span className={cn("pointer-events-none absolute left-2.5 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full", tone.dot)} aria-hidden />
      <select
        value={value}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange(e.target.value as FhItemStatus)}
        className={cn(
          "h-8 w-full cursor-pointer appearance-none rounded-md border pl-6 pr-7 text-xs font-medium shadow-sm",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
          tone.pill,
        )}
      >
        {FH_ITEM_STATUSES.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-60" aria-hidden />
    </div>
  )
}

const TOGGLE_ICON: Record<FhItemStatus, { icon: typeof Circle; cls: string }> = {
  PENDING: { icon: Circle, cls: "text-muted-foreground/70 hover:text-green-600" },
  IN_PROGRESS: { icon: CircleDot, cls: "text-blue-600 hover:text-green-600 dark:text-blue-400" },
  COMPLETED: { icon: CheckCircle2, cls: "text-green-600 dark:text-green-400" },
  NA: { icon: MinusCircle, cls: "text-muted-foreground/60" },
}

/** Checklist tick: open → Completed, closed → back to Pending. */
export function StatusToggle({ value, onChange, disabled, itemLabel }: {
  value: FhItemStatus
  onChange: (v: FhItemStatus) => void
  disabled?: boolean
  itemLabel: string
}) {
  const open = isItemOpen(value)
  const { icon: Icon, cls } = TOGGLE_ICON[value] ?? TOGGLE_ICON.PENDING
  const action = open ? "Mark completed" : `${FH_ITEM_STATUS_LABEL[value]}: mark as pending again`
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChange(open ? "COMPLETED" : "PENDING")}
      title={action}
      aria-label={`${itemLabel}: ${action}`}
      className={cn(
        "-m-1 shrink-0 rounded-full p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
        cls,
      )}
    >
      <Icon className="h-5 w-5" strokeWidth={value === "COMPLETED" ? 2 : 1.75} />
    </button>
  )
}
