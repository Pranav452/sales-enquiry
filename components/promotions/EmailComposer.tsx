"use client"

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { useQuery } from "@tanstack/react-query"
import { Paperclip, Send, UserPlus, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { FastLink } from "@/components/ui/fast-link"
import { useUser } from "@/components/layout/UserContext"
import { useDebounced, usePagedList } from "@/lib/hooks/usePagedList"
import { cn } from "@/lib/utils"
import {
  DEFAULT_BODY, DEFAULT_SUBJECT, firstEmail, fmtDate, greeting, mailtoLink, MAX_MAILTO, MAX_RECIPIENTS, merge, pdfFileName, PLACEHOLDERS,
  sheetProblem, TITLES, toCustomerSheet, todayIST, unknownPlaceholders, type Person, type PromoSheet,
} from "@/lib/promotions"
import { api, areaCls, errText, Field, Notice, Pager, selectCls, sendJson, td, th } from "./shared"

interface Candidate extends Person { id: string; pod: string; stage: string; opted_out: boolean; last_sent: string | null }

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let bin = ""
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

export function EmailComposer({ sheetId }: { sheetId: number }) {
  const { data, error } = useQuery({
    queryKey: ["promo-sheet", sheetId],
    queryFn: () => api<{ sheet: PromoSheet }>(`/api/promotions/sheets/${sheetId}`), staleTime: Infinity,
  })
  if (error) return <div className="mx-auto max-w-6xl p-6"><Notice tone="error">{errText(error)}</Notice></div>
  if (!data) return <p className="p-10 text-center text-sm text-muted-foreground">Loading...</p>
  return <Composer sheetId={sheetId} sheet={data.sheet} />
}

function Composer({ sheetId, sheet }: { sheetId: number; sheet: PromoSheet }) {
  const router = useRouter()
  const user = useUser()
  const [picked, setPicked] = useState<Person[]>([])
  const [subject, setSubject] = useState(DEFAULT_SUBJECT)
  const [body, setBody] = useState(DEFAULT_BODY)
  const [sender, setSender] = useState(user?.fullName || user?.salesperson || "")
  const [followUp, setFollowUp] = useState("")
  const [at, setAt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const today = todayIST()
  const problem = sheetProblem(sheet, today)
  const index = Math.min(at, Math.max(0, picked.length - 1))
  const sample: Person = picked[index] ?? { title: "Mr.", contact_person: "ABC", client_name: "Sample Exports Pvt Ltd", email: "sample@example.com" }
  const ctx = { sheet_title: sheet.title, valid_to: sheet.valid_to, sender }
  const bad = unknownPlaceholders(subject + body)
  const emails = picked.map((p) => p.email)
  const invalid = picked.filter((p) => firstEmail(p.email) !== p.email.trim().toLowerCase() || !p.client_name.trim())
  const duplicate = new Set(emails.map((e) => e.trim().toLowerCase())).size !== emails.length
  const noTitle = picked.filter((p) => greeting(p) === "Dear Sir/Madam" || (!p.title && greeting(p) === `Dear ${p.contact_person.trim()}`)).length
  const tooLong = picked.filter((p) => mailtoLink(subject, body, p, ctx).length > MAX_MAILTO).length
  const blocked = problem
    ?? (!subject.trim() || !body.trim() ? "Subject and message are required."
      : !sender.trim() ? "Enter the sender name."
      : bad.length ? `Unknown placeholder: ${bad.join(", ")}` : null)
  const sendBlocked = blocked
    ?? (!picked.length ? "Select at least one recipient."
      : invalid.length ? `Fix company or email for ${invalid.length} recipient(s).`
      : tooLong ? "The message is too long for a mail app to open. Please shorten it."
      : duplicate ? "The same email address is listed twice."
      : followUp && followUp < today ? "Follow-up date must be today or later." : null)

  const update = (i: number, p: Partial<Person>) => setPicked((l) => l.map((x, n) => (n === i ? { ...x, ...p } : x)))
  const add = (list: Person[]) => setPicked((cur) => {
    const have = new Set(cur.map((p) => p.email))
    return [...cur, ...list.filter((p) => p.email && !have.has(p.email) && have.add(p.email))].slice(0, MAX_RECIPIENTS)
  })

  async function send() {
    setBusy(true); setError(null)
    try {
      const { rateSheetPdf } = await import("@/lib/promotions-pdf")
      const doc = await rateSheetPdf(toCustomerSheet(sheet), user?.company ?? "manilal")
      const { id } = await sendJson<{ id: number }>("/api/promotions/campaigns", "POST", {
        subject, body, sender_name: sender.trim(), pdf_base64: toBase64(doc.output("arraybuffer")),
        sheet_id: sheetId, follow_up_date: followUp || null, branch: user?.branch ?? null, recipients: picked,
      })
      doc.save(pdfFileName(sheet.title))   // a mail link cannot carry an attachment
      router.push(`/promotions/campaigns/${id}`)
    } catch (e) { setError(errText(e)); setBusy(false) }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6">
      <div>
        <FastLink href={`/promotions/sheets/${sheetId}`} className="text-xs text-muted-foreground hover:text-foreground">Back to rate sheet</FastLink>
        <h1 className="text-xl font-semibold text-foreground">Email: {sheet.title}</h1>
        <p className="text-sm text-muted-foreground">Valid until {fmtDate(sheet.valid_to)}. Each shipper gets a separate, personally addressed email.</p>
      </div>
      {problem && <Notice tone="error">{problem}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      <section className="space-y-3 rounded-lg border border-border p-4">
        <h2 className="text-sm font-semibold">1. Choose shippers</h2>
        <CandidateList picked={new Set(emails)} onAdd={add} onRemove={(e) => setPicked((l) => l.filter((p) => p.email !== e))} />
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <h3 className="text-sm font-medium">Selected ({picked.length} of max {MAX_RECIPIENTS})</h3>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={picked.length >= MAX_RECIPIENTS} onClick={() => setPicked((l) => [...l, { title: "", contact_person: "", client_name: "", email: "" }])}><UserPlus className="h-3.5 w-3.5" /> Add someone else</Button>
            {picked.length > 0 && <Button size="sm" variant="ghost" onClick={() => setPicked([])}>Clear</Button>}
          </div>
        </div>
        {noTitle > 0 && <p className="text-xs text-amber-700 dark:text-amber-300">{noTitle} selected without a full title and name. Fill them in below; the system never guesses Mr. or Ms.</p>}
        {picked.length > 0 && (
          <div className="max-h-80 overflow-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted"><tr><th className={th}>Title</th><th className={th}>Name</th><th className={th}>Company</th><th className={th}>Email</th><th className={th}>Greeting</th><th /></tr></thead>
              <tbody>
                {picked.map((p, i) => (
                  <tr key={i} className={cn("border-t border-border", i === index && "bg-blue-50/60 dark:bg-blue-950/20")} onFocus={() => setAt(i)}>
                    <td className={td}><select aria-label={`Title, recipient ${i + 1}`} className={cn(selectCls, "h-8")} value={p.title} onChange={(e) => update(i, { title: e.target.value })}><option value="">-</option>{TITLES.map((t) => <option key={t}>{t}</option>)}</select></td>
                    <td className={td}><Input aria-label={`Name, recipient ${i + 1}`} className="h-8 min-w-[130px]" maxLength={100} value={p.contact_person} onChange={(e) => update(i, { contact_person: e.target.value })} /></td>
                    <td className={td}><Input aria-label={`Company, recipient ${i + 1}`} className="h-8 min-w-[160px]" maxLength={200} value={p.client_name} onChange={(e) => update(i, { client_name: e.target.value })} /></td>
                    <td className={td}><Input aria-label={`Email, recipient ${i + 1}`} className="h-8 min-w-[180px]" maxLength={200} value={p.email} onChange={(e) => update(i, { email: e.target.value })} /></td>
                    <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>{greeting(p)}</td>
                    <td className={td}><button type="button" aria-label={`Remove recipient ${i + 1}`} onClick={() => setPicked((l) => l.filter((_, n) => n !== i))} className="rounded p-1 text-muted-foreground hover:text-destructive"><X className="h-3.5 w-3.5" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-3 rounded-lg border border-border p-4">
          <h2 className="text-sm font-semibold">2. Write the email</h2>
          <Field label="Subject"><Input value={subject} maxLength={250} onChange={(e) => setSubject(e.target.value)} /></Field>
          <Field label="Message"><textarea rows={13} maxLength={10000} className={areaCls} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
          <p className="text-xs text-muted-foreground">Filled in for each shipper: {PLACEHOLDERS.join("  ")}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Sender name"><Input value={sender} maxLength={100} onChange={(e) => setSender(e.target.value)} /></Field>
            <Field label="Follow-up reminder (optional)"><Input type="date" min={today} value={followUp} onChange={(e) => setFollowUp(e.target.value)} /></Field>
          </div>
        </section>

        <section className="flex flex-col gap-3 rounded-lg border border-border p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">3. Review and send</h2>
            {picked.length > 1 && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Button size="sm" variant="outline" disabled={index === 0} onClick={() => setAt(index - 1)}>Previous</Button>
                {index + 1} / {picked.length}
                <Button size="sm" variant="outline" disabled={index >= picked.length - 1} onClick={() => setAt(index + 1)}>Next</Button>
              </div>
            )}
          </div>
          <div className="flex-1 rounded-md border border-border bg-white p-4 text-sm text-slate-800">
            <p className="text-xs text-slate-500">To: {sample.email || "-"}{!picked.length && " (example)"}</p>
            <p className="mb-3 border-b border-slate-200 pb-2 font-medium">{merge(subject, sample, ctx)}</p>
            <p className="whitespace-pre-wrap break-words">{merge(body, sample, ctx)}</p>
            <p className="mt-3 inline-flex items-center gap-1.5 rounded border border-slate-200 px-2 py-1 text-xs"><Paperclip className="h-3 w-3" /> {pdfFileName(sheet.title)}</p>
          </div>
          <p className="text-xs text-muted-foreground">Emails go out from your own mail app. The PDF downloads so you can attach it.</p>
          {sendBlocked && <p className="text-xs text-amber-700 dark:text-amber-300">{sendBlocked}</p>}
          <div className="flex justify-end">
            <Button disabled={busy || !!sendBlocked} onClick={send}><Send className="h-4 w-4" /> {busy ? "Preparing..." : `Continue with ${picked.length} email${picked.length === 1 ? "" : "s"}`}</Button>
          </div>
        </section>
      </div>
    </div>
  )
}

function CandidateList({ picked, onAdd, onRemove }: { picked: Set<string>; onAdd: (p: Person[]) => void; onRemove: (email: string) => void }) {
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const dq = useDebounced(q.trim())
  const params = useMemo(() => ({ q: dq }), [dq])
  const list = usePagedList<Candidate>("/api/promotions/recipients", page, params)
  const person = (c: Candidate): Person => ({ title: c.title, contact_person: c.contact_person, client_name: c.client_name, email: c.email })
  const usable = list.rows.filter((c) => c.email && !c.opted_out)

  async function optOut(c: Candidate) {
    setError(null)
    try {
      await sendJson("/api/promotions/recipients", "PATCH", { email: c.email, opted_out: !c.opted_out })
      if (!c.opted_out) onRemove(c.email)
      await list.invalidate()
    } catch (e) { setError(errText(e)) }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} placeholder="Company, person, email or port" aria-label="Search contacts" className="w-64" />
        <Button size="sm" variant="outline" disabled={!usable.some((c) => !picked.has(c.email))} onClick={() => onAdd(usable.map(person))}>Select all on page</Button>
        <span className="ml-auto text-xs text-muted-foreground">{list.total} contacts with an email</span>
      </div>
      {(error ?? list.error) && <Notice tone="error">{error ?? list.error}</Notice>}
      <div className={cn("overflow-x-auto rounded-lg border border-border", list.isFetching && "opacity-60")}>
        <table className="w-full text-sm">
          <thead><tr className="border-b border-border bg-muted/50"><th className="w-8" /><th className={th}>Company</th><th className={th}>Contact</th><th className={th}>Email</th><th className={th}>POD</th><th className={th}>Last rate email</th><th /></tr></thead>
          <tbody>
            {list.rows.map((c) => (
              <tr key={c.id} className={cn("border-b border-border last:border-0", c.opted_out && "opacity-60")}>
                <td className="pl-3"><input type="checkbox" aria-label={`Select ${c.client_name}`} disabled={!c.email || c.opted_out} checked={picked.has(c.email)} onChange={(e) => (e.target.checked ? onAdd([person(c)]) : onRemove(c.email))} /></td>
                <td className={td}>{c.client_name}{c.stage === "CLIENT" && <span className="ml-1.5 text-xs text-emerald-600">Client</span>}</td>
                <td className={cn(td, "whitespace-nowrap")}>{[c.title, c.contact_person].filter(Boolean).join(" ") || "-"}</td>
                <td className={cn(td, "text-muted-foreground")}>{c.email || "Invalid address"}</td>
                <td className={cn(td, "text-muted-foreground")}>{c.pod || "-"}</td>
                <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>{fmtDate(c.last_sent)}</td>
                <td className={cn(td, "whitespace-nowrap text-right")}>{c.email && <button type="button" onClick={() => optOut(c)} className="text-xs text-muted-foreground hover:text-foreground hover:underline">{c.opted_out ? "Opted out - undo" : "Do not email"}</button>}</td>
              </tr>
            ))}
            {!list.rows.length && <tr><td colSpan={7} className="py-6 text-center text-sm text-muted-foreground">{list.isLoading ? "Loading..." : "No contacts with an email match."}</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager page={page} totalPages={list.totalPages} onPage={setPage} />
    </div>
  )
}
