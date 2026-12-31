// ============================================================
// Rate PDF: customer rate sheets built from liner rates (safe on client + server)
// ============================================================

export type RateCol = "r20" | "r40" | "r40hc"

export const RATE_COLS: { key: RateCol; label: string }[] = [
  { key: "r20",   label: "20'GP" },
  { key: "r40",   label: "40'GP" },
  { key: "r40hc", label: "40'HC" },
]

/** `sell` replaces the calculated price when set. It may be text, e.g. "Case to case". */
export interface RateCell { buy: number | null; sell: string }

export interface SheetItem {
  id: string
  origin: string
  port: string
  country: string
  line: string
  transit: string
  /** Validity of the liner rate this row was copied from (YYYY-MM-DD). */
  liner_valid_to: string | null
  r20: RateCell
  r40: RateCell
  r40hc: RateCell
  /** Charges on top of this row's rate, printed in the row itself. */
  charges: string
}

export interface Margin {
  type: "flat" | "percent"
  r20: number
  r40: number
  r40hc: number
  /** Round the selling price UP to a multiple of this. 0 = no rounding. */
  round: number
}

export interface RateSheet {
  title: string
  subtitle: string
  currency: string
  valid_from: string
  valid_to: string
  /** Charges that apply to every row, printed below the table. */
  charges: string
  terms: string
  margin: Margin
  show_line: boolean
  show_transit: boolean
  items: SheetItem[]
}

export const MAX_ITEMS = 300

export const DEFAULT_TERMS = [
  "Rates are subject to space and equipment availability.",
  "Rates are subject to change without prior notice.",
  "Local charges at origin and destination are additional unless stated above.",
].join("\n")

export function emptySheet(): RateSheet {
  return {
    title: "", subtitle: "", currency: "USD",
    valid_from: "", valid_to: "", charges: "", terms: DEFAULT_TERMS,
    margin: { type: "flat", r20: 0, r40: 0, r40hc: 0, round: 0 },
    show_line: false, show_transit: false, items: [],
  }
}

const origins = (items: Pick<SheetItem, "origin">[]) =>
  [...new Set(items.map((i) => i.origin.trim().toUpperCase()).filter(Boolean))]

/** Suggested subtitle: names the source port when every row shares it. */
export function autoSubtitle(items: Pick<SheetItem, "origin">[]): string {
  const from = origins(items)
  return !items.length ? "" : from.length === 1 ? `EXPORT RATES | EX ${from[0]}` : "EXPORT RATES"
}

// ─── Additional charges ──────────────────────────────────────

const UNITS: Record<string, string> = { teu: "TEU", ctr: "container", bl: "BL" }

/**
 * Turns liner surcharges ("BAF:incl;FAF:70/teu;AMS:extra") into customer wording
 * ("FAF USD 70/TEU, AMS extra"). Charges already included in the rate are left out.
 */
export function chargesText(surcharges: string | null, currency: string): string {
  return (surcharges ?? "").split(";").map((part) => {
    const at = part.indexOf(":")
    if (at < 0) return part.trim()
    const code = part.slice(0, at).trim(), value = part.slice(at + 1).trim()
    if (/^incl/i.test(value)) return ""
    // Different amount per size: 75/20-105/40
    const sized = /^([\d.]+)\/20'?-([\d.]+)\/40'?$/.exec(value)
    if (sized) return `${code} ${currency} ${sized[1]}/20' & ${sized[2]}/40'`
    const amount = /^([\d.]+)(?:\/(\w+))?$/.exec(value)
    if (amount) return `${code} ${currency} ${amount[1]}${amount[2] ? `/${UNITS[amount[2].toLowerCase()] ?? amount[2]}` : ""}`
    return `${code} ${value}`.trim()
  }).filter(Boolean).join(", ")
}

// ─── Pricing ─────────────────────────────────────────────────

/** Calculated selling price, or null when there is no buy rate. */
export function calcSell(buy: number | null, m: Margin, col: RateCol): number | null {
  if (buy === null) return null
  // Work in cents so 100 * 1.15 does not become 114.99999999999999
  const raw = m.type === "percent" ? buy * (1 + m[col] / 100) : buy + m[col]
  const cents = Math.round(raw * 100)
  const step = Math.round(m.round * 100)
  return (step > 0 ? Math.ceil(cents / step) * step : cents) / 100
}

export function formatRate(n: number): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 })
}

/** What the customer sees in a cell. */
export function displaySell(cell: RateCell, m: Margin, col: RateCol): string {
  const own = cell.sell.trim()
  if (own) {
    const n = Number(own.replace(/,/g, ""))
    return Number.isFinite(n) ? formatRate(n) : own
  }
  const v = calcSell(cell.buy, m, col)
  return v === null ? "-" : formatRate(v)
}

/** True when a manual price is a number below the buy rate. */
export function isBelowCost(cell: RateCell, m: Margin, col: RateCol): boolean {
  if (cell.buy === null) return false
  const own = cell.sell.trim()
  const v = own ? Number(own.replace(/,/g, "")) : calcSell(cell.buy, m, col)
  return v !== null && Number.isFinite(v) && v < cell.buy
}

// ─── Customer copy ───────────────────────────────────────────

export interface CustomerSheet {
  title: string
  subtitle: string
  currency: string
  valid_from: string
  valid_to: string
  charges: string[]
  terms: string[]
  show_line: boolean
  show_transit: boolean
  /** Set when the rows start from different ports. */
  show_origin: boolean
  /** Set when at least one row has its own charges. */
  show_charges: boolean
  rows: { origin: string; port: string; line: string; transit: string; rates: [string, string, string]; charges: string }[]
}

const toLines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean)

/** The only shape the PDF renderer accepts: no buy rate and no margin in it. */
export function toCustomerSheet(s: RateSheet): CustomerSheet {
  return {
    title: s.title, subtitle: s.subtitle, currency: s.currency,
    valid_from: s.valid_from, valid_to: s.valid_to,
    charges: toLines(s.charges), terms: toLines(s.terms),
    show_line: s.show_line, show_transit: s.show_transit, show_origin: origins(s.items).length > 1,
    show_charges: s.items.some((i) => i.charges.trim()),
    rows: s.items.map((i) => ({
      origin: i.origin,
      port: i.port,
      line: s.show_line ? i.line : "",
      transit: s.show_transit ? i.transit : "",
      rates: [
        displaySell(i.r20, s.margin, "r20"),
        displaySell(i.r40, s.margin, "r40"),
        displaySell(i.r40hc, s.margin, "r40hc"),
      ],
      charges: i.charges.trim(),
    })),
  }
}

// ─── Sanitising input ────────────────────────────────────────

const str = (v: unknown, max: number) => (typeof v === "string" ? v : "").slice(0, max)
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null)

export function isIsoDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(v + "T00:00:00Z")
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}
const date = (v: unknown) => (isIsoDate(v) ? v : "")

function cell(v: unknown): RateCell {
  const c = (v ?? {}) as Record<string, unknown>
  return { buy: num(c.buy), sell: str(c.sell, 30) }
}

/** Rebuilds a sheet from untrusted JSON. */
export function sanitizeSheet(input: unknown): RateSheet {
  const s = (input ?? {}) as Record<string, unknown>
  const m = (s.margin ?? {}) as Record<string, unknown>
  const items = Array.isArray(s.items) ? s.items : []
  return {
    title: str(s.title, 150).trim(),
    subtitle: str(s.subtitle, 150).trim(),
    currency: str(s.currency, 5).trim().toUpperCase() || "USD",
    valid_from: date(s.valid_from),
    valid_to: date(s.valid_to),
    charges: str(s.charges, 4000),
    terms: str(s.terms, 4000),
    margin: {
      type: m.type === "percent" ? "percent" : "flat",
      r20: num(m.r20) ?? 0, r40: num(m.r40) ?? 0, r40hc: num(m.r40hc) ?? 0,
      round: Math.max(0, num(m.round) ?? 0),
    },
    show_line: s.show_line === true,
    show_transit: s.show_transit === true,
    items: items.slice(0, MAX_ITEMS).map((raw, i) => {
      const r = (raw ?? {}) as Record<string, unknown>
      return {
        id: str(r.id, 40) || `row-${i}`,
        origin: str(r.origin, 100).trim(), port: str(r.port, 100).trim(), country: str(r.country, 100).trim(),
        line: str(r.line, 50).trim(), transit: str(r.transit, 30).trim(),
        liner_valid_to: date(r.liner_valid_to) || null,
        r20: cell(r.r20), r40: cell(r.r40), r40hc: cell(r.r40hc),
        charges: str(r.charges, 500),
      }
    }),
  }
}

/** Reason a sheet cannot be made into a PDF, or null. */
export function sheetProblem(s: RateSheet, today: string): string | null {
  if (!s.title) return "Give the rate sheet a title."
  if (!s.items.length) return "Add at least one destination."
  if (s.items.some((i) => !i.port)) return "Every row needs a destination."
  if (!s.valid_to) return "Set a valid-until date."
  if (s.valid_from && s.valid_from > s.valid_to) return "Valid-from is after valid-until."
  if (s.valid_to < today) return "This rate sheet has expired. Update its validity first."
  return null
}

/** Today in India, YYYY-MM-DD. */
export function todayIST(): string {
  return new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)
}

export function fmtDate(d: string | null | undefined): string {
  if (!d) return "-"
  const p = new Date(d.length === 10 ? d + "T00:00:00Z" : d)
  return isNaN(p.getTime()) ? d
    : p.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })
}

export function pdfFileName(title: string): string {
  return `${title.replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "Rate_Sheet"}.pdf`
}
