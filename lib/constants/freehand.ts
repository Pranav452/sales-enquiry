// Freehand Shipment Tracking — checklist definition + shared helpers.
// Used by both the API (app/api/freehand/**) and the UI (app/(protected)/freehand/**).
//
// Dates:     'YYYY-MM-DD'        (ETD, ETA, DONE_DATE)
// Deadlines: 'YYYY-MM-DD HH:mm'  (DUE_AT) in IST, so plain string compare = time compare.

// ─── Item status ──────────────────────────────────────────────
export const FH_ITEM_STATUSES = [
  { value: "PENDING",     label: "Pending" },
  { value: "IN_PROGRESS", label: "In Progress" },
  { value: "COMPLETED",   label: "Completed" },
  { value: "NA",          label: "Not Applicable" },
] as const

export type FhItemStatus = (typeof FH_ITEM_STATUSES)[number]["value"]
export const FH_ITEM_STATUS_VALUES = new Set<string>(FH_ITEM_STATUSES.map((s) => s.value))
export const FH_ITEM_STATUS_LABEL: Record<string, string> = Object.fromEntries(
  FH_ITEM_STATUSES.map((s) => [s.value, s.label]),
)
/** Statuses that close an item (no longer counts as pending / overdue). */
export const FH_CLOSED_STATUSES: readonly FhItemStatus[] = ["COMPLETED", "NA"]
export const isItemOpen = (status: string) => status !== "COMPLETED" && status !== "NA"

// ─── Shipment status ──────────────────────────────────────────
export const FH_SHIPMENT_STATUSES = [
  { value: "ONGOING",   label: "Ongoing" },
  { value: "COMPLETED", label: "Completed" },
  { value: "CANCELLED", label: "Cancelled" },
] as const
export type FhShipmentStatus = (typeof FH_SHIPMENT_STATUSES)[number]["value"]
export const FH_SHIPMENT_STATUS_LABEL: Record<string, string> = Object.fromEntries(
  FH_SHIPMENT_STATUSES.map((s) => [s.value, s.label]),
)

export const FH_GATE_IN_AT = [
  { value: "PORT", label: "Port" },
  { value: "CFS",  label: "CFS" },
] as const

// ─── Sections + checkpoints ───────────────────────────────────
export type FhSectionKey = "BOOKING" | "STUFFING" | "DOCS" | "VGM" | "FINAL"

export const FH_SECTIONS: { key: FhSectionKey; no: number; title: string }[] = [
  { key: "BOOKING",  no: 1, title: "Booking & Initial Shipment Details" },
  { key: "STUFFING", no: 2, title: "Empty Container & Stuffing" },
  { key: "DOCS",     no: 3, title: "Documentation & Customs Process" },
  { key: "VGM",      no: 4, title: "VGM & Container Movement" },
  { key: "FINAL",    no: 5, title: "Final Shipment Updates" },
]

export interface FhItemDef {
  key: string
  section: FhSectionKey
  label: string
  /** Label for the completion date field. */
  dateLabel: string
  /** Set for cut-off driven activities: label of the deadline field ("SI cut-off"). Any item may still carry a due date. */
  cutoff?: string
}

/** The 16 checkpoints, in display order. SORT_ORDER = index + 1. */
export const FH_ITEMS: FhItemDef[] = [
  { key: "BOOKING_CONFIRMED", section: "BOOKING",  label: "Booking confirmation",                 dateLabel: "Confirmed on" },

  { key: "EMPTY_PICKUP",      section: "STUFFING", label: "Empty container pickup",               dateLabel: "Picked up on" },
  { key: "STUFFING",          section: "STUFFING", label: "Stuffing",                             dateLabel: "Stuffed on" },
  { key: "CARGO_READY",       section: "STUFFING", label: "Cargo readiness",                      dateLabel: "Ready on" },

  { key: "SI_SUBMISSION",     section: "DOCS",     label: "Shipping Instruction (SI) submission", dateLabel: "Submitted on", cutoff: "SI cut-off" },
  { key: "SB_FILING",         section: "DOCS",     label: "Shipping Bill filing",                 dateLabel: "Filed on" },
  { key: "CUSTOMS_CLEARANCE", section: "DOCS",     label: "Customs clearance",                    dateLabel: "Cleared on" },
  { key: "LEO",               section: "DOCS",     label: "Let Export Order (LEO) received",      dateLabel: "Received on" },

  { key: "VGM_SUBMISSION",    section: "VGM",      label: "VGM submission",                       dateLabel: "Submitted on", cutoff: "VGM cut-off" },
  { key: "GATE_IN",           section: "VGM",      label: "Container gate-in (Port / CFS)",       dateLabel: "Gated in on",  cutoff: "Gate-in cut-off" },

  { key: "DRAFT_BL_RECEIVED", section: "FINAL",    label: "Draft BL received",                    dateLabel: "Received on" },
  { key: "DRAFT_BL_APPROVED", section: "FINAL",    label: "Draft BL approval",                    dateLabel: "Approved on" },
  { key: "FINAL_BL_RECEIVED", section: "FINAL",    label: "Final BL received",                    dateLabel: "Received on" },
  { key: "SAILING_CONFIRMED", section: "FINAL",    label: "Vessel sailing confirmation",          dateLabel: "Sailed on" },
  { key: "ATD",               section: "FINAL",    label: "Actual departure (ATD)",               dateLabel: "ATD" },
  { key: "PRE_ALERT",         section: "FINAL",    label: "Pre-alert / document submission",      dateLabel: "Sent on" },
]

export const FH_ITEM_MAP: Record<string, FhItemDef> = Object.fromEntries(FH_ITEMS.map((i) => [i.key, i]))
export const FH_ITEM_KEYS = new Set(FH_ITEMS.map((i) => i.key))

/**
 * Shipment header fields shown at the top of each section (TBL_FH_SHIPMENTS columns,
 * snake_case as returned by the API). Booking no is required.
 */
export const FH_SECTION_FIELDS: Record<FhSectionKey, { key: string; label: string; type: "text" | "date" | "number" | "line" | "port" | "container" | "gate" | "textarea" }[]> = {
  BOOKING: [
    { key: "shipping_line",  label: "Shipping line",   type: "line" },
    { key: "booking_no",     label: "Booking number",  type: "text" },
    { key: "vessel",         label: "Vessel",          type: "text" },
    { key: "voyage",         label: "Voyage",          type: "text" },
    { key: "etd",            label: "ETD",             type: "date" },
    { key: "eta",            label: "ETA",             type: "date" },
    { key: "pol",            label: "POL",             type: "port" },
    { key: "pod",            label: "POD",             type: "port" },
    { key: "container_type", label: "Container type",  type: "container" },
    { key: "container_qty",  label: "Quantity",        type: "number" },
  ],
  STUFFING: [
    { key: "container_nos",     label: "Container number(s)", type: "textarea" },
    { key: "stuffing_location", label: "Stuffing location",   type: "text" },
  ],
  DOCS: [
    { key: "sb_no", label: "Shipping Bill number", type: "text" },
  ],
  VGM: [
    { key: "gate_in_at", label: "Gate-in at", type: "gate" },
  ],
  FINAL: [],
}

// ─── Reminders ────────────────────────────────────────────────
/** Open items whose deadline is within this many hours count as "due soon" (reminders + amber highlight). */
export const FH_DUE_SOON_HOURS = 48

// ─── IST time helpers (server is UTC, users are in India; IST has no DST) ──
const IST_OFFSET_MS = 330 * 60 * 1000

/** 'YYYY-MM-DD HH:mm' in IST, `hoursAhead` from now. */
export function istNow(hoursAhead = 0): string {
  return new Date(Date.now() + IST_OFFSET_MS + hoursAhead * 3_600_000).toISOString().slice(0, 16).replace("T", " ")
}

/** 'YYYY-MM-DD' today in IST. */
export function istToday(): string {
  return istNow().slice(0, 10)
}

/** Minutes until a 'YYYY-MM-DD HH:mm' IST deadline (negative = past). */
export function minutesUntil(dueAt: string, now: string = istNow()): number {
  const toMs = (s: string) => Date.parse(s.replace(" ", "T") + ":00Z")
  return Math.round((toMs(dueAt) - toMs(now)) / 60_000)
}

export function isOverdue(item: { status: string; due_at: string | null }, now: string = istNow()): boolean {
  return isItemOpen(item.status) && !!item.due_at && item.due_at < now
}

export function isDueSoon(item: { status: string; due_at: string | null }, now: string = istNow()): boolean {
  if (!isItemOpen(item.status) || !item.due_at || item.due_at < now) return false
  return minutesUntil(item.due_at, now) <= FH_DUE_SOON_HOURS * 60
}

/** Completed after its deadline (DONE_DATE is a date, so compare on the day). */
export function completedLate(item: { status: string; due_at: string | null; done_date: string | null }): boolean {
  return item.status === "COMPLETED" && !!item.due_at && !!item.done_date && item.done_date > item.due_at.slice(0, 10)
}

/** "3h left" · "2d 4h left" · "5h overdue" · "3d overdue". */
export function dueRelativeLabel(dueAt: string, now: string = istNow()): string {
  const m = minutesUntil(dueAt, now)
  const abs = Math.abs(m)
  const d = Math.floor(abs / 1440)
  const h = Math.floor((abs % 1440) / 60)
  const min = abs % 60
  const span = d > 0 ? (h > 0 && d < 3 ? `${d}d ${h}h` : `${d}d`) : h > 0 ? `${h}h` : `${min}m`
  return m < 0 ? `${span} overdue` : `${span} left`
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** 'YYYY-MM-DD' → '12 Dec 2026'. */
export function formatFhDate(d: string | null | undefined): string {
  if (!d) return "—"
  const [y, m, day] = d.slice(0, 10).split("-")
  if (!y || !m || !day) return d
  return `${Number(day)} ${MONTHS[Number(m) - 1] ?? m} ${y}`
}

/** 'YYYY-MM-DD HH:mm' → '12 Dec, 17:00'. */
export function formatDueAt(s: string | null | undefined): string {
  if (!s) return "—"
  const [date, time] = s.split(" ")
  const [, m, day] = date.split("-")
  return `${Number(day)} ${MONTHS[Number(m) - 1] ?? m}${time ? `, ${time}` : ""}`
}

/** <input type="datetime-local"> value ↔ stored DUE_AT. */
export const dueAtToInput = (s: string | null | undefined) => (s ? s.replace(" ", "T") : "")
export const inputToDueAt = (v: string) => (v ? v.slice(0, 16).replace("T", " ") : null)

/** Validates 'YYYY-MM-DD'. */
export const isDateStr = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)
/** Validates 'YYYY-MM-DD HH:mm'. */
export const isDueAtStr = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(v)

/** Display reference for a shipment id: 42 → 'FH-00042'. */
export const fhRef = (id: string | number) => `FH-${String(id).padStart(5, "0")}`
