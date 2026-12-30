// Mails: written here, sent from the user's own mail app. Safe on client + server.

export interface MailTo { client_name: string; email: string }

export interface MailRow {
  id: number; subject: string; body: string; sender_name: string | null; sender_email: string; created_at: string
  recipients: (MailTo & { contact_id: number | null; lead_id: number | null })[]
}

export const MAX_TO = 50
export const MAX_SUBJECT = 250
export const MAX_BODY = 10_000

const EMAIL_RE = /^[^\s@,;<>"'()\\]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i

/** Every valid address in a field that may hold several, lower-cased and without repeats. */
export function allEmails(raw: string | null | undefined): string[] {
  return [...new Set((raw ?? "").split(/[\s,;/<>]+/).map((e) => e.trim().replace(/\.$/, "").toLowerCase())
    .filter((e) => e.length <= 200 && EMAIL_RE.test(e)))]
}

/** Windows cuts off or ignores mail links much beyond 2,000 characters. */
const MAX_LINK = 1900

/**
 * Link that opens the default mail app with the email filled in. When the message
 * is too long for a link, `bodyLeftOut` is true and the user has to paste it.
 */
export function mailtoLink(m: { to: string[]; subject: string; body: string }): { href: string; bodyLeftOut: boolean } {
  const to = m.to.map((e) => encodeURIComponent(e).replace(/%40/g, "@")).join(",")
  const head = `mailto:${to}?subject=${encodeURIComponent(m.subject.replace(/[\r\n]+/g, " "))}`
  const full = `${head}&body=${encodeURIComponent(m.body.replace(/\r?\n/g, "\r\n"))}`
  return full.length <= MAX_LINK ? { href: full, bodyLeftOut: false } : { href: head, bodyLeftOut: true }
}
