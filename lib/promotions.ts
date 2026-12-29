// ============================================================
// Rate Promotions — types and pure logic (safe on client + server)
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
  port: string
  country: string
  line: string
  transit: string
  /** Validity of the liner rate this row was copied from (YYYY-MM-DD). */
  liner_valid_to: string | null
  r20: RateCell
  r40: RateCell
  r40hc: RateCell
}

export interface Margin {
  type: "flat" | "percent"
  r20: number
  r40: number
  r40hc: number
  /** Round the selling price UP to a multiple of this. 0 = no rounding. */
  round: number
}

export interface PromoSheet {
  title: string
  subtitle: string
  currency: string
  valid_from: string
  valid_to: string
  charges: string
  terms: string
  margin: Margin
  show_line: boolean
  show_transit: boolean
  items: SheetItem[]
}

export const MAX_ITEMS = 300
export const MAX_RECIPIENTS = 200
export const MAX_PDF_BYTES = 3 * 1024 * 1024

export const DEFAULT_TERMS = [
  "Rates are subject to space and equipment availability.",
  "Rates are subject to change without prior notice.",
  "Local charges at origin and destination are additional unless stated above.",
].join("\n")

export function emptySheet(): PromoSheet {
  return {
    title: "", subtitle: "EXPORT RATES | EX NHAVA SHEVA", currency: "USD",
    valid_from: "", valid_to: "", charges: "", terms: DEFAULT_TERMS,
    margin: { type: "flat", r20: 0, r40: 0, r40hc: 0, round: 0 },
    show_line: false, show_transit: false, items: [],
  }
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
  rows: { port: string; line: string; transit: string; rates: [string, string, string] }[]
}

const toLines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean)

/** The only shape the PDF renderer accepts: no buy rate and no margin in it. */
export function toCustomerSheet(s: PromoSheet): CustomerSheet {
  return {
    title: s.title, subtitle: s.subtitle, currency: s.currency,
    valid_from: s.valid_from, valid_to: s.valid_to,
    charges: toLines(s.charges), terms: toLines(s.terms),
    show_line: s.show_line, show_transit: s.show_transit,
    rows: s.items.map((i) => ({
      port: i.port,
      line: s.show_line ? i.line : "",
      transit: s.show_transit ? i.transit : "",
      rates: [
        displaySell(i.r20, s.margin, "r20"),
        displaySell(i.r40, s.margin, "r40"),
        displaySell(i.r40hc, s.margin, "r40hc"),
      ],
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
export function sanitizeSheet(input: unknown): PromoSheet {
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
        port: str(r.port, 100).trim(), country: str(r.country, 100).trim(),
        line: str(r.line, 50).trim(), transit: str(r.transit, 30).trim(),
        liner_valid_to: date(r.liner_valid_to) || null,
        r20: cell(r.r20), r40: cell(r.r40), r40hc: cell(r.r40hc),
      }
    }),
  }
}

/** Reason a sheet cannot be sent to customers, or null. */
export function sheetProblem(s: PromoSheet, today: string): string | null {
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

// ─── Recipients and personalisation ──────────────────────────

export const TITLES = ["Mr.", "Ms.", "Mrs.", "Dr.", "Capt."] as const

export interface Person { title: string; contact_person: string; client_name: string; email: string }

const EMAIL_RE = /^[^\s@,;<>"'()\\]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i

/** First valid address in a field that may hold several. Lower-cased; "" if none. */
export function firstEmail(raw: string | null | undefined): string {
  return (raw ?? "").split(/[\s,;/<>]+/).map((e) => e.trim().replace(/\.$/, ""))
    .find((e) => e.length <= 200 && EMAIL_RE.test(e))?.toLowerCase() ?? ""
}

/** Splits "MR RAMESH KUMAR" into title + name. Never guesses a missing title. */
export function splitTitle(raw: string | null | undefined): { title: string; name: string } {
  const s = (raw ?? "").replace(/\s+/g, " ").trim()
  if (!/[a-z\u0080-\uffff]/i.test(s) || /^(n\.?\/?a\.?|none|nil|null|unknown|test)$/i.test(s)) return { title: "", name: "" }
  const m = s.match(/^(mr|ms|mrs|dr|capt)(?:\.\s*|\s+)(.+)$/i)
  if (!m) return { title: "", name: s }
  return { title: TITLES.find((t) => t.toLowerCase() === m[1].toLowerCase() + ".") ?? "", name: m[2].trim() }
}

export function greeting(p: Pick<Person, "title" | "contact_person">): string {
  const { title, name } = splitTitle(p.contact_person)
  if (!name) return "Dear Sir/Madam"
  const t = p.title || title
  return `Dear ${t ? t + " " : ""}${name}`
}

export const PLACEHOLDERS = ["{greeting}", "{name}", "{company}", "{sheet}", "{valid_until}", "{sender}"] as const

export interface MergeContext { sheet_title: string; valid_to: string | null; sender: string }

/** Single pass, so a client name containing "{sender}" is not expanded again. */
export function merge(template: string, p: Person, c: MergeContext): string {
  const values: Record<string, string> = {
    greeting: greeting(p),
    name: splitTitle(p.contact_person).name || "Sir/Madam",
    company: p.client_name, sheet: c.sheet_title,
    valid_until: fmtDate(c.valid_to), sender: c.sender,
  }
  return template.replace(/\{(\w+)\}/g, (all, k: string) => (Object.hasOwn(values, k) ? values[k] : all))
}

/** Placeholders in the template that would reach the customer unreplaced. */
export function unknownPlaceholders(template: string): string[] {
  const known = new Set<string>(PLACEHOLDERS)
  return [...new Set(template.match(/\{\w+\}/g) ?? [])].filter((x) => !known.has(x))
}

export const DEFAULT_SUBJECT = "{sheet} - Ocean freight rates valid until {valid_until}"
export const DEFAULT_BODY = `{greeting},

Good day!

Please find attached our latest ocean freight rates for {company}: {sheet}, valid until {valid_until}.

Kindly share your upcoming shipment details, and we will be glad to assist with space and bookings.

Best regards,
{sender}`

/** Windows cuts off or ignores mail links much beyond 2,000 characters. */
export const MAX_MAILTO = 1900

/** Link that opens the default mail app with this shipper's email filled in. */
export function mailtoLink(subject: string, body: string, p: Person, c: MergeContext): string {
  const enc = (v: string) => encodeURIComponent(v.replace(/\r?\n/g, "\r\n"))
  const to = encodeURIComponent(p.email).replace(/%40/g, "@")
  return `mailto:${to}?subject=${enc(merge(subject, p, c).replace(/[\r\n]+/g, " "))}&body=${enc(merge(body, p, c))}`
}

export function pdfFileName(title: string): string {
  return `${title.replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "Rate_Sheet"}.pdf`
}

// ─── API row types ───────────────────────────────────────────

export type RecipientStatus = "PENDING" | "SENT"

export interface CampaignRow {
  id: number; sheet_title: string; subject: string; created_at: string; follow_up_date: string | null
  sender_name: string | null; valid_to: string | null
  total: number; sent: number
}

export interface RecipientRow extends Person {
  id: number; status: RecipientStatus; sent_at: string | null
  contact_id: number | null; lead_id: number | null; activity_id: number | null
  follow_status: string | null; reminder_date: string | null; reminder_done: boolean | null
  last_activity: string | null
}
