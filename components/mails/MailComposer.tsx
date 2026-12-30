"use client"

import { useEffect, useMemo, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { Send, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { FastLink } from "@/components/ui/fast-link"
import { Input } from "@/components/ui/input"
import { api, areaCls, errText, Field, Notice, Pager, sendJson } from "@/components/ui/page-kit"
import { useDebounced, usePagedList } from "@/lib/hooks/usePagedList"
import { allEmails, mailtoLink, MAX_BODY, MAX_SUBJECT, MAX_TO, type MailTo } from "@/lib/mails"

interface Candidate { client_name: string; contact_person: string; source: string; emails: string[] }

export function MailComposer() {
  const queryClient = useQueryClient()
  const [to, setTo] = useState<MailTo[]>([])
  const [subject, setSubject] = useState("")
  const [body, setBody] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState<{ id: number; href: string; paste: boolean } | null>(null)

  const draft = !sent && !!(subject.trim() || body.trim())
  useEffect(() => {
    if (!draft) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [draft])

  const add = (list: MailTo[]) => setTo((cur) => {
    const have = new Set(cur.map((p) => p.email))
    return [...cur, ...list.filter((p) => !have.has(p.email) && have.add(p.email))].slice(0, MAX_TO)
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["/api/mails"] })
    void queryClient.invalidateQueries({ queryKey: ["mail-history"] })
  }

  async function send() {
    setBusy(true); setError(null)
    const mail = { subject: subject.replace(/\s+/g, " ").trim(), body: body.trim() }
    const { href, bodyLeftOut } = mailtoLink({ ...mail, to: to.map((p) => p.email) })
    try {
      if (bodyLeftOut) await navigator.clipboard.writeText(mail.body)
        .catch(() => { throw new Error("This message is too long to open in a mail app, and it could not be copied. Shorten it or allow clipboard access.") })
      const { id } = await sendJson<{ id: number }>("/api/mails", "POST", { ...mail, to })
      setSent({ id, href, paste: bodyLeftOut })
      refresh()
      openMailApp(href)
    } catch (e) { setError(errText(e)) }
    finally { setBusy(false) }
  }

  async function undo(id: number) {
    setError(null)
    try { await api(`/api/mails/${id}`, { method: "DELETE" }); setSent(null); refresh() }
    catch (e) { setError(errText(e)) }
  }

  function reset() { setTo([]); setSubject(""); setBody(""); setSent(null); setError(null) }

  if (sent) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
        <h1 className="text-xl font-semibold text-foreground">{subject}</h1>
        {error && <Notice tone="error">{error}</Notice>}
        <Notice tone="ok">Opened in your mail app and logged. Press Send there to finish.</Notice>
        {sent.paste && <Notice tone="warn">The message was too long to fill in automatically. It is copied: paste it into the mail with Ctrl+V.</Notice>}
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={reset}>Write another</Button>
          <Button variant="outline" onClick={() => openMailApp(sent.href)}>Open again</Button>
          <Button variant="ghost" onClick={() => undo(sent.id)}>Did not send it: remove from log and edit</Button>
          <FastLink href="/mails" className="ml-auto text-sm text-blue-600 hover:underline">View all mails</FastLink>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
      <div>
        <FastLink href="/mails" className="text-xs text-muted-foreground hover:text-foreground">Mails</FastLink>
        <h1 className="text-xl font-semibold text-foreground">New mail</h1>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <ToField to={to} onAdd={add} onRemove={(email) => setTo((l) => l.filter((p) => p.email !== email))} />
      {to.length > 1 && <p className="text-xs text-amber-700 dark:text-amber-300">All {to.length} people get the same mail and can see each other&apos;s addresses. To hide them, move them to Bcc in your mail app.</p>}
      <Field label="Subject"><Input value={subject} maxLength={MAX_SUBJECT} onChange={(e) => setSubject(e.target.value)} /></Field>
      <Field label="Message"><textarea rows={14} maxLength={MAX_BODY} className={areaCls} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">Send opens your mail app. Add attachments, Cc or Bcc there.</p>
        <Button disabled={busy || !to.length || !subject.trim() || !body.trim()} onClick={send}><Send className="h-4 w-4" /> {busy ? "Opening..." : "Send"}</Button>
      </div>
    </div>
  )
}

function openMailApp(href: string) { window.location.href = href }

function ToField({ to, onAdd, onRemove }: { to: MailTo[]; onAdd: (p: MailTo[]) => void; onRemove: (email: string) => void }) {
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState(false)
  const dq = useDebounced(q.trim())
  const params = useMemo(() => ({ q: dq }), [dq])
  const list = usePagedList<Candidate>("/api/mails/recipients", page, params)
  const typed = allEmails(q)
  const picked = new Set(to.map((p) => p.email))
  const options = list.rows.flatMap((c) => c.emails.map((email) => ({ ...c, email })))

  function addTyped() {
    if (!typed.length) return
    onAdd(typed.map((email) => ({ client_name: "", email })))
    setQ(""); setPage(1)
  }

  return (
    <div className="space-y-2" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }} onKeyDown={(e) => { if (e.key === "Escape") setOpen(false) }}>
      <Field label="To">
        <Input value={q} autoComplete="off" placeholder="Search contacts and sales leads, or type an email address" onFocus={() => setOpen(true)}
          onChange={(e) => { setQ(e.target.value); setPage(1); setOpen(true) }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTyped() } }} />
      </Field>
      {open && (
        <div tabIndex={-1} className="space-y-2 rounded-lg border border-border bg-background p-2 shadow-sm">
          {typed.length > 0 && <Button size="sm" variant="outline" onClick={addTyped}>Add {typed.join(", ")}</Button>}
          {list.error && <Notice tone="error">{list.error}</Notice>}
          <ul className="max-h-64 overflow-y-auto">
            {options.map((c) => (
              <li key={`${c.source}|${c.client_name}|${c.contact_person}|${c.email}`}>
                <button type="button" disabled={picked.has(c.email)} onClick={() => onAdd([{ client_name: c.client_name, email: c.email }])}
                  className="flex w-full flex-wrap items-baseline gap-x-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent disabled:opacity-50">
                  <span className="font-medium">{c.client_name || c.email}</span>
                  {c.contact_person && <span className="text-xs text-muted-foreground">{c.contact_person}</span>}
                  <span className="text-xs text-muted-foreground">{c.email}</span>
                  <span className="ml-auto text-xs text-muted-foreground">{picked.has(c.email) ? "Added" : c.source}</span>
                </button>
              </li>
            ))}
            {!options.length && <li className="px-2 py-3 text-sm text-muted-foreground">{list.isLoading ? "Loading..." : "No contact or lead with an email matches."}</li>}
          </ul>
          <Pager page={page} totalPages={list.totalPages} onPage={setPage} />
        </div>
      )}
      {to.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {to.map((p) => (
            <li key={p.email} className="flex items-center gap-1 rounded-full border border-border bg-muted/50 py-0.5 pl-3 pr-1 text-xs">
              {p.client_name && <span className="font-medium">{p.client_name}</span>}<span className="text-muted-foreground">{p.email}</span>
              <button type="button" aria-label={`Remove ${p.email}`} onClick={() => onRemove(p.email)} className="rounded-full p-1 text-muted-foreground hover:text-destructive"><X className="h-3 w-3" /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
