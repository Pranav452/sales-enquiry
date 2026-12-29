import { firstEmail, isIsoDate, MAX_PDF_BYTES, MAX_RECIPIENTS, TITLES, unknownPlaceholders, type Person } from "@/lib/promotions"

export interface DraftInput { subject: string; body: string; sender_name: string; pdf: Buffer }

/** Checks the email text and PDF of a campaign request. Throws a message for the user. */
export function readDraft(b: Record<string, unknown>): DraftInput {
  const text = (v: unknown, max: number) => (typeof v === "string" ? v : "").trim().slice(0, max)
  const subject = text(b.subject, 250)
  const body = text(b.body, 10_000)
  if (!subject || !body) throw new Error("Subject and message are required.")
  const bad = unknownPlaceholders(subject + body)
  if (bad.length) throw new Error(`Unknown placeholder: ${bad.join(", ")}`)
  const pdf = Buffer.from(typeof b.pdf_base64 === "string" ? b.pdf_base64 : "", "base64")
  if (pdf.length > MAX_PDF_BYTES) throw new Error("The rate sheet PDF is too large.")
  if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("The rate sheet PDF is missing.")
  return { subject, body, sender_name: text(b.sender_name, 100), pdf }
}

export function readPerson(v: unknown): Person {
  const p = (v ?? {}) as Record<string, unknown>
  const text = (x: unknown, max: number) => (typeof x === "string" ? x : "").replace(/\s+/g, " ").trim().slice(0, max)
  const title = text(p.title, 10)
  return {
    client_name: text(p.client_name, 200),
    contact_person: text(p.contact_person, 100),
    title: (TITLES as readonly string[]).includes(title) ? title : "",
    email: firstEmail(text(p.email, 300)),
  }
}

export function readRecipients(v: unknown): Person[] {
  const seen = new Set<string>()
  const out: Person[] = []
  for (const raw of Array.isArray(v) ? v : []) {
    const p = readPerson(raw)
    if (!p.email) throw new Error(`Invalid email for ${p.client_name || "a recipient"}.`)
    if (!p.client_name) throw new Error(`Company name missing for ${p.email}.`)
    if (seen.has(p.email)) continue
    seen.add(p.email)
    out.push(p)
  }
  if (!out.length) throw new Error("Select at least one recipient.")
  if (out.length > MAX_RECIPIENTS) throw new Error(`Maximum ${MAX_RECIPIENTS} recipients per campaign.`)
  return out
}

export function readFollowUp(v: unknown, today: string): string | null {
  if (!v) return null
  if (!isIsoDate(v) || v < today) throw new Error("Follow-up date must be today or later.")
  return v
}
