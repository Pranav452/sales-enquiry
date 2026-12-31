"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowDown, ArrowUp, Download, Eye, Plus, Save, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { FastLink } from "@/components/ui/fast-link"
import { useUser } from "@/components/layout/UserContext"
import { cn } from "@/lib/utils"
import {
  autoSubtitle, calcSell, chargesText, emptySheet, fmtDate, formatRate, isBelowCost, MAX_ITEMS, pdfFileName, RATE_COLS, sheetProblem, toCustomerSheet,
  todayIST, type RateSheet, type RateCol, type SheetItem,
} from "@/lib/rate-pdf"
import { LinerRatePicker, type LinerRate } from "./LinerRatePicker"
import { api, areaCls, errText, Field, Notice, selectCls, sendJson, td, th } from "@/components/ui/page-kit"

const numOrNull = (v: string) => (v.trim() === "" || !Number.isFinite(Number(v)) ? null : Number(v))

function fromLiner(r: LinerRate): SheetItem {
  return {
    id: `fr-${r.id}`, origin: r.origin_port ?? "", port: r.port || r.country, country: r.country, line: r.line,
    transit: r.transit_days ? `${r.transit_days} days` : "", liner_valid_to: r.valid_to,
    r20: { buy: r.rate_20, sell: "" }, r40: { buy: r.rate_40, sell: "" },
    // Liner rates are stored with one 40' price; start 40'HC from the same figure.
    r40hc: { buy: r.rate_40, sell: "" },
    charges: chargesText(r.surcharges, r.currency),
  }
}

export function SheetBuilder({ id }: { id: number | null }) {
  const { data, error } = useQuery({
    queryKey: ["rate-sheet", id],
    queryFn: () => api<{ sheet: RateSheet }>(`/api/rate-pdf/sheets/${id}`),
    enabled: id !== null, staleTime: Infinity,
  })
  if (error) return <div className="mx-auto max-w-6xl p-6"><Notice tone="error">{errText(error)}</Notice></div>
  if (id !== null && !data) return <p className="p-10 text-center text-sm text-muted-foreground">Loading rate sheet...</p>
  return <Editor id={id} initial={data?.sheet ?? emptySheet()} />
}

function Editor({ id, initial }: { id: number | null; initial: RateSheet }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const company = useUser()?.company ?? "manilal"
  const [sheet, setSheet] = useState(initial)
  const [saved, setSaved] = useState(() => JSON.stringify(initial))
  const [picking, setPicking] = useState(initial.items.length === 0)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ tone: "ok" | "error" | "warn"; text: string } | null>(null)
  const [preview, setPreview] = useState<string | null>(null)

  const dirty = JSON.stringify(sheet) !== saved
  const today = todayIST()
  const problem = sheetProblem(sheet, today)
  const added = useMemo(() => new Set(sheet.items.map((i) => i.id)), [sheet.items])
  const belowCost = sheet.items.filter((i) => RATE_COLS.some((c) => isBelowCost(i[c.key], sheet.margin, c.key)))
  const outlives = sheet.valid_to ? sheet.items.filter((i) => i.liner_valid_to && i.liner_valid_to < sheet.valid_to) : []

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  const set = <K extends keyof RateSheet>(k: K, v: RateSheet[K]) => setSheet((s) => ({ ...s, [k]: v }))
  const setMargin = (p: Partial<RateSheet["margin"]>) => setSheet((s) => ({ ...s, margin: { ...s.margin, ...p } }))
  const setItem = (i: number, p: Partial<SheetItem>) =>
    setSheet((s) => ({ ...s, items: s.items.map((x, n) => (n === i ? { ...x, ...p } : x)) }))
  const move = (i: number, d: -1 | 1) => setSheet((s) => {
    const items = [...s.items]
    const [x] = items.splice(i, 1)
    items.splice(i + d, 0, x)
    return { ...s, items }
  })

  function addRates(rates: LinerRate[]) {
    const currency = sheet.items.length ? sheet.currency : rates[0].currency
    const ok = rates.filter((r) => r.currency === currency && !added.has(`fr-${r.id}`)).slice(0, MAX_ITEMS - sheet.items.length)
    const skipped = rates.length - ok.length
    setMessage(skipped ? { tone: "warn", text: `${skipped} rate(s) not added: a sheet holds one currency (${currency}) and up to ${MAX_ITEMS} rows.` } : null)
    if (!ok.length) return
    const ends = ok.map((r) => r.valid_to).filter((d): d is string => !!d).sort()
    setSheet((s) => {
      const items = [...s.items, ...ok.map(fromLiner)]
      // Keep the suggested subtitle in step until the user writes their own.
      const subtitle = s.subtitle === autoSubtitle(s.items) ? autoSubtitle(items) : s.subtitle
      return { ...s, currency, subtitle, valid_to: s.valid_to || ends[0] || "", items }
    })
  }

  function addBlank() {
    set("items", [...sheet.items, {
      id: `m-${crypto.randomUUID()}`, origin: "", port: "", country: "", line: "", transit: "", liner_valid_to: null,
      r20: { buy: null, sell: "" }, r40: { buy: null, sell: "" }, r40hc: { buy: null, sell: "" }, charges: "",
    }])
  }

  async function save(): Promise<number | null> {
    setBusy("save"); setMessage(null)
    const snapshot = sheet
    try {
      const res = await sendJson<{ id: number }>(id ? `/api/rate-pdf/sheets/${id}` : "/api/rate-pdf/sheets", id ? "PUT" : "POST", snapshot)
      setSaved(JSON.stringify(snapshot))
      queryClient.setQueryData(["rate-sheet", res.id], { id: res.id, sheet: snapshot })
      void queryClient.invalidateQueries({ queryKey: ["/api/rate-pdf/sheets"] })
      setMessage({ tone: "ok", text: "Rate sheet saved." })
      return res.id
    } catch (e) {
      setMessage({ tone: "error", text: errText(e) })
      return null
    } finally { setBusy(null) }
  }

  async function onSave() {
    const newId = await save()
    if (newId && !id) router.replace(`/rate-pdf/${newId}`)
  }

  async function makePdf(download: boolean) {
    setBusy("pdf"); setMessage(null)
    try {
      const { rateSheetPdf } = await import("@/lib/rate-pdf-render")
      const doc = await rateSheetPdf(toCustomerSheet(sheet), company)
      if (download) doc.save(pdfFileName(sheet.title))
      else setPreview(URL.createObjectURL(doc.output("blob")))
    } catch (e) { setMessage({ tone: "error", text: errText(e) }) }
    finally { setBusy(null) }
  }

  const m = sheet.margin
  const unit = m.type === "percent" ? "%" : sheet.currency

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <FastLink href="/rate-pdf" className="text-xs text-muted-foreground hover:text-foreground">Rate PDF</FastLink>
          <h1 className="text-xl font-semibold text-foreground">{sheet.title || "New rate PDF"}</h1>
          <p className="text-xs text-muted-foreground">{dirty ? "Unsaved changes" : id ? "All changes saved" : "Not saved yet"}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={!!busy || !!problem} onClick={() => makePdf(false)}><Eye className="h-4 w-4" /> Preview</Button>
          <Button disabled={!!busy || !!problem} onClick={() => makePdf(true)}><Download className="h-4 w-4" /> Download PDF</Button>
          <Button variant="outline" disabled={!!busy || !sheet.title.trim() || (!dirty && !!id)} onClick={onSave}><Save className="h-4 w-4" /> {busy === "save" ? "Saving..." : "Save"}</Button>
        </div>
      </div>

      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {problem && sheet.items.length > 0 && <Notice tone="warn">Before you can preview or download: {problem}</Notice>}
      {belowCost.length > 0 && <Notice tone="warn">Selling below the liner rate: {belowCost.map((i) => i.port).slice(0, 6).join(", ")}{belowCost.length > 6 ? "..." : ""}</Notice>}
      {outlives.length > 0 && <Notice tone="warn">Your sheet is valid longer than the liner rate for {outlives.map((i) => `${i.port} (${fmtDate(i.liner_valid_to)})`).slice(0, 4).join(", ")}{outlives.length > 4 ? ` and ${outlives.length - 4} more` : ""}.</Notice>}

      <section className="grid gap-3 rounded-lg border border-border p-4 sm:grid-cols-2 lg:grid-cols-5">
        <Field label="Title" className="lg:col-span-2"><Input value={sheet.title} maxLength={150} placeholder="Far East Service" onChange={(e) => set("title", e.target.value)} /></Field>
        <Field label="Subtitle" className="lg:col-span-3"><Input value={sheet.subtitle} maxLength={150} onChange={(e) => set("subtitle", e.target.value)} /></Field>
        <Field label="Valid from (optional)"><Input type="date" value={sheet.valid_from} onChange={(e) => set("valid_from", e.target.value)} /></Field>
        <Field label="Valid until"><Input type="date" value={sheet.valid_to} onChange={(e) => set("valid_to", e.target.value)} /></Field>
        <Field label="Currency"><Input value={sheet.currency} maxLength={5} onChange={(e) => set("currency", e.target.value.toUpperCase())} /></Field>
        <div className="flex flex-col justify-end gap-1.5 text-sm lg:col-span-2">
          <label className="flex items-center gap-2"><input type="checkbox" checked={sheet.show_line} onChange={(e) => set("show_line", e.target.checked)} /> Show shipping line to customer</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={sheet.show_transit} onChange={(e) => set("show_transit", e.target.checked)} /> Show transit time to customer</label>
        </div>
      </section>

      <section className="space-y-3 rounded-lg border border-border p-4">
        <div>
          <h2 className="text-sm font-semibold">Profit margin</h2>
          <p className="text-xs text-muted-foreground">Added to every liner rate. Never shown to the customer.</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Type">
            <select className={selectCls} value={m.type} onChange={(e) => setMargin({ type: e.target.value as "flat" | "percent" })}>
              <option value="flat">Amount per container</option><option value="percent">Percentage</option>
            </select>
          </Field>
          {RATE_COLS.map((c) => (
            <Field key={c.key} label={`${c.label} (${unit})`}>
              <Input type="number" step="any" className="w-28" value={m[c.key]} onChange={(e) => setMargin({ [c.key]: Number(e.target.value) || 0 })} />
            </Field>
          ))}
          <Field label="Round up to">
            <select className={selectCls} value={m.round} onChange={(e) => setMargin({ round: Number(e.target.value) })}>
              <option value={0}>No rounding</option><option value={1}>Nearest 1</option><option value={5}>Nearest 5</option><option value={10}>Nearest 10</option>
            </select>
          </Field>
        </div>
      </section>

      <section className="space-y-3 rounded-lg border border-border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">Rates ({sheet.items.length})</h2>
            <p className="text-xs text-muted-foreground">Leave Sell empty to use liner rate plus margin, or type your own price or text such as &quot;Case to case&quot;. Additional charges print in the same row; edit or clear them here.</p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setPicking((p) => !p)}>{picking ? "Hide liner rates" : "Add from liner rates"}</Button>
            <Button size="sm" variant="outline" disabled={sheet.items.length >= MAX_ITEMS} onClick={addBlank}><Plus className="h-3.5 w-3.5" /> Blank row</Button>
          </div>
        </div>
        {picking && (
          <div className="rounded-lg bg-muted/30 p-3">
            <LinerRatePicker added={added} onAdd={addRates} />
          </div>
        )}
        {sheet.items.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/50">
                  <th className={th}>From</th><th className={th}>To</th><th className={th}>Line</th><th className={th}>Transit</th>
                  {RATE_COLS.map((c) => <th key={c.key} className={th}>{c.label} <span className="font-normal">liner / sell</span></th>)}
                  <th className={th}>Additional charges</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sheet.items.map((it, i) => (
                  <tr key={it.id} className="border-b border-border last:border-0">
                    <td className={td}><Input aria-label={`Source, row ${i + 1}`} value={it.origin} maxLength={100} className="h-8 min-w-[120px]" onChange={(e) => setItem(i, { origin: e.target.value })} /></td>
                    <td className={td}><Input aria-label={`Destination, row ${i + 1}`} value={it.port} maxLength={100} className="h-8 min-w-[150px]" onChange={(e) => setItem(i, { port: e.target.value })} /></td>
                    <td className={td}><Input aria-label={`Line, row ${i + 1}`} value={it.line} maxLength={50} className="h-8 w-24" onChange={(e) => setItem(i, { line: e.target.value })} /></td>
                    <td className={td}><Input aria-label={`Transit, row ${i + 1}`} value={it.transit} maxLength={30} className="h-8 w-20" onChange={(e) => setItem(i, { transit: e.target.value })} /></td>
                    {RATE_COLS.map((c) => <RateInputs key={c.key} col={c.key} label={`${c.label} ${it.port}`} item={it} sheet={sheet} onChange={(cell) => setItem(i, { [c.key]: cell })} />)}
                    <td className={td}><Input aria-label={`Additional charges, row ${i + 1}`} title={it.charges} value={it.charges} maxLength={500} placeholder="None" className="h-8 min-w-[240px]" onChange={(e) => setItem(i, { charges: e.target.value })} /></td>
                    <td className={cn(td, "whitespace-nowrap text-right text-muted-foreground")}>
                      <button type="button" aria-label={`Move ${it.port} up`} disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1 hover:text-foreground disabled:opacity-30"><ArrowUp className="h-3.5 w-3.5" /></button>
                      <button type="button" aria-label={`Move ${it.port} down`} disabled={i === sheet.items.length - 1} onClick={() => move(i, 1)} className="rounded p-1 hover:text-foreground disabled:opacity-30"><ArrowDown className="h-3.5 w-3.5" /></button>
                      <button type="button" aria-label={`Remove ${it.port}`} onClick={() => set("items", sheet.items.filter((_, n) => n !== i))} className="rounded p-1 hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="grid gap-4 rounded-lg border border-border p-4 md:grid-cols-2">
        <Field label="Charges for all destinations (optional, one per line)"><textarea rows={6} maxLength={4000} className={areaCls} value={sheet.charges} placeholder="THC, BL fee, seal charges..." onChange={(e) => set("charges", e.target.value)} /></Field>
        <Field label="Terms and conditions (one per line)"><textarea rows={6} maxLength={4000} className={areaCls} value={sheet.terms} onChange={(e) => set("terms", e.target.value)} /></Field>
      </section>

      {preview && (
        <div role="dialog" aria-modal="true" aria-label="Rate sheet preview" className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onKeyDown={(e) => { if (e.key === "Escape") setPreview(null) }}>
          <div className="flex h-[92vh] w-full max-w-4xl flex-col rounded-lg bg-background shadow-xl">
            <div className="flex items-center justify-between border-b border-border px-4 py-2">
              <span className="text-sm font-medium">What the customer receives</span>
              <button type="button" autoFocus aria-label="Close preview" onClick={() => setPreview(null)} className="rounded p-1 text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
            </div>
            <iframe src={preview} title="Rate sheet PDF" className="flex-1 rounded-b-lg" />
          </div>
        </div>
      )}
    </div>
  )
}

function RateInputs({ col, label, item, sheet, onChange }: {
  col: RateCol; label: string; item: SheetItem; sheet: RateSheet; onChange: (c: SheetItem[RateCol]) => void
}) {
  const c = item[col]
  const auto = calcSell(c.buy, sheet.margin, col)
  return (
    <td className={td}>
      <div className="flex gap-1">
        <Input type="number" step="any" aria-label={`${label} liner rate`} value={c.buy ?? ""} className="h-8 w-20 text-muted-foreground" onChange={(e) => onChange({ ...c, buy: numOrNull(e.target.value) })} />
        <Input aria-label={`${label} selling price`} value={c.sell} maxLength={30} placeholder={auto === null ? "-" : formatRate(auto)}
          className={cn("h-8 w-24 font-medium placeholder:text-foreground", isBelowCost(c, sheet.margin, col) && "border-amber-500")}
          onChange={(e) => onChange({ ...c, sell: e.target.value })} />
      </div>
    </td>
  )
}
