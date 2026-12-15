"use client"

import { useState, type FormEvent } from "react"
import { AlertTriangle, Clock, Loader2, Pencil } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Combobox } from "@/components/ui/combobox"
import { useUser } from "@/components/layout/UserContext"
import {
  BRANCHES,
  CONTAINER_TYPES,
  LINKS_SALES_PERSONS,
  MANILAL_SALES_PERSONS,
  PORT_CITIES,
  SHIPPING_LINES,
} from "@/lib/constants/dropdowns"
import {
  FH_GATE_IN_AT,
  FH_SECTION_FIELDS,
  formatFhDate,
  type FhItemDef,
  type FhSectionKey,
} from "@/lib/constants/freehand"
import type { FhChecklistItem, FhItemPatch, FhShipmentDetail, FhUser } from "@/lib/types/freehand"
import type { FhHeaderPatch } from "./freehand-queries"
import { dueState, fieldLabel, selectClass, textareaClass } from "./freehand-ui"
import { ItemRow } from "./ItemRow"

/** A shipment header field: the contract's section fields plus the parties / reference fields. */
export interface HeaderField {
  key: string
  label: string
  type: (typeof FH_SECTION_FIELDS)[FhSectionKey][number]["type"] | "person" | "branch"
}

/** Column widths from TBL_FH_SHIPMENTS. */
const MAX_LEN: Record<string, number> = {
  booking_no: 50, vessel: 100, voyage: 30, stuffing_location: 200, sb_no: 50, container_nos: 500,
  shipper: 200, consignee: 200, job_no: 50, sales_person: 50, branch: 20,
}

const GATE_LABEL: Record<string, string> = Object.fromEntries(FH_GATE_IN_AT.map((g) => [g.value, g.label]))

function rawValue(s: FhShipmentDetail, key: string): string {
  const v = (s as unknown as Record<string, unknown>)[key]
  return v == null ? "" : String(v)
}

function displayValue(f: HeaderField, raw: string): string {
  if (!raw) return ""
  if (f.type === "date") return formatFhDate(raw)
  if (f.type === "gate") return GATE_LABEL[raw] ?? raw
  return raw
}

const withCurrent = (list: readonly string[], v: string) => (v && !list.includes(v) ? [v, ...list] : list)

function FieldInput({ f, value, onChange, id }: { f: HeaderField; value: string; onChange: (v: string) => void; id: string }) {
  const user = useUser()
  switch (f.type) {
    case "date":
      return <Input id={id} type="date" value={value} onChange={(e) => onChange(e.target.value)} />
    case "number":
      return <Input id={id} type="number" inputMode="numeric" min={0} step={1} value={value} onChange={(e) => onChange(e.target.value)} />
    case "line":
      return <Combobox value={value} onChange={onChange} options={SHIPPING_LINES} placeholder="Search or type a line" />
    case "port":
      return <Combobox value={value} onChange={onChange} options={PORT_CITIES} placeholder="Search or type a port" />
    case "person":
      return (
        <Combobox
          value={value}
          onChange={onChange}
          options={user?.company === "links" ? LINKS_SALES_PERSONS : MANILAL_SALES_PERSONS}
          placeholder="Search sales person"
        />
      )
    case "branch":
      return (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={selectClass}>
          <option value="">Select</option>
          {withCurrent(BRANCHES, value).map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
      )
    case "container":
      return (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={selectClass}>
          <option value="">Select</option>
          {withCurrent(CONTAINER_TYPES, value).map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      )
    case "gate":
      return (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={selectClass}>
          <option value="">Not set</option>
          {FH_GATE_IN_AT.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
        </select>
      )
    case "textarea":
      return (
        <textarea
          id={id}
          rows={3}
          value={value}
          maxLength={MAX_LEN[f.key]}
          onChange={(e) => onChange(e.target.value)}
          placeholder="One per line, or comma separated"
          className={textareaClass}
        />
      )
    default:
      return <Input id={id} value={value} maxLength={MAX_LEN[f.key]} onChange={(e) => onChange(e.target.value)} />
  }
}

/**
 * Shipment header fields with an Edit / Save toggle. Used at the top of each
 * section and for the parties card. Only changed fields are sent.
 */
export function HeaderFields({ fields, idPrefix, shipment, readOnly, onSave, title, gridClass = "sm:grid-cols-2 xl:grid-cols-4" }: {
  fields: HeaderField[]
  idPrefix: string
  shipment: FhShipmentDetail
  readOnly: boolean
  onSave: (patch: FhHeaderPatch) => Promise<boolean>
  /** Card-style header row with the Edit button; without it the button sits beside the values. */
  title?: string
  gridClass?: string
}) {
  const [editing, setEditing] = useState<Record<string, string> | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (fields.length === 0) return null

  function startEdit() {
    setError(null)
    setEditing(Object.fromEntries(fields.map((f) => [f.key, rawValue(shipment, f.key)])))
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    if (!editing) return
    const patch: Record<string, string | number | null> = {}
    for (const f of fields) {
      const next = (editing[f.key] ?? "").trim()
      if (next === rawValue(shipment, f.key).trim()) continue
      if (f.key === "booking_no" && !next) {
        setError("Booking number cannot be blank.")
        return
      }
      if (f.type === "number") {
        if (!next) { patch[f.key] = null; continue }
        const n = Number(next)
        if (!Number.isInteger(n) || n < 0) {
          setError(`${f.label} must be a whole number.`)
          return
        }
        patch[f.key] = n
        continue
      }
      patch[f.key] = next || null
    }
    const etd = (editing.etd ?? shipment.etd ?? "").trim()
    const eta = (editing.eta ?? shipment.eta ?? "").trim()
    if (etd && eta && eta < etd) {
      setError("ETA cannot be before ETD.")
      return
    }
    if (Object.keys(patch).length === 0) {
      setEditing(null)
      return
    }
    setSaving(true)
    setError(null)
    const ok = await onSave(patch as FhHeaderPatch)
    setSaving(false)
    if (ok) setEditing(null)
  }

  const anyValue = fields.some((f) => rawValue(shipment, f.key))
  const editButton = !readOnly && !editing && (
    <Button type="button" variant="outline" size="sm" onClick={startEdit} className="shrink-0">
      <Pencil className="h-3.5 w-3.5" />
      {anyValue ? "Edit" : "Add details"}
    </Button>
  )
  const heading = title && (
    <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      {editButton}
    </div>
  )

  if (editing) {
    return (
      <>
      {heading}
      <form onSubmit={handleSave} className={cn("space-y-3 px-4 py-4", !title && "border-b border-border bg-muted/30")}>
        <div className={cn("grid gap-3", gridClass)}>
          {fields.map((f) => {
            const id = `${idPrefix}-${f.key}`
            return (
              <div key={f.key} className={cn("space-y-1.5", f.type === "textarea" && "sm:col-span-2")}>
                <label htmlFor={id} className={fieldLabel}>
                  {f.label}
                  {f.key === "booking_no" && <span className="ml-0.5 text-destructive">*</span>}
                </label>
                <FieldInput f={f} id={id} value={editing[f.key] ?? ""} onChange={(v) => setEditing((s) => (s ? { ...s, [f.key]: v } : s))} />
              </div>
            )
          })}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {error && <p role="alert" className="mr-auto text-xs text-destructive">{error}</p>}
          <Button type="button" variant="outline" size="sm" onClick={() => { setEditing(null); setError(null) }} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={saving}>
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Save details
          </Button>
        </div>
      </form>
      </>
    )
  }

  return (
    <>
    {heading}
    <div className={cn("flex items-start gap-3 px-4 py-3", !title && "border-b border-border bg-muted/30")}>
      <dl className={cn("grid min-w-0 flex-1 gap-x-4 gap-y-2.5", gridClass)}>
        {fields.map((f) => {
          const shown = displayValue(f, rawValue(shipment, f.key))
          return (
            <div key={f.key} className={cn("min-w-0", f.type === "textarea" && "sm:col-span-2")}>
              <dt className="text-[11px] font-medium text-muted-foreground">{f.label}</dt>
              <dd
                className={cn(
                  "mt-0.5 text-sm",
                  shown ? "text-foreground" : "text-muted-foreground",
                  f.type === "textarea" ? "whitespace-pre-line break-words" : "truncate",
                )}
                title={f.type === "textarea" ? undefined : shown}
              >
                {shown || "—"}
              </dd>
            </div>
          )
        })}
      </dl>
      {!title && editButton}
    </div>
    </>
  )
}

export function SectionCard({ section, shipment, items, now, users, usersLoading, readOnly, onPatchItem, onSaveHeader }: {
  section: { key: FhSectionKey; no: number; title: string }
  shipment: FhShipmentDetail
  items: { def: FhItemDef; item: FhChecklistItem }[]
  now: string
  users: FhUser[] | undefined
  usersLoading: boolean
  readOnly: boolean
  onPatchItem: (itemId: string, patch: FhItemPatch) => Promise<boolean>
  onSaveHeader: (patch: FhHeaderPatch) => Promise<boolean>
}) {
  const doneCount = items.filter(({ item }) => item.status === "COMPLETED" || item.status === "NA").length
  const overdue = items.filter(({ item }) => dueState(item, now) === "overdue").length
  const soon = items.filter(({ item }) => dueState(item, now) === "soon").length
  const complete = items.length > 0 && doneCount === items.length

  return (
    <section
      id={`section-${section.key}`}
      aria-labelledby={`section-${section.key}-title`}
      className="scroll-mt-4 overflow-hidden rounded-xl border border-border bg-card shadow-sm md:scroll-mt-48"
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border px-4 py-3">
        <span
          className={cn(
            "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
            complete ? "bg-green-600 text-white" : "bg-primary/10 text-primary",
          )}
          aria-hidden
        >
          {section.no}
        </span>
        <h2 id={`section-${section.key}-title`} className="min-w-0 flex-1 text-sm font-semibold text-foreground">
          {section.title}
        </h2>
        <span className="flex items-center gap-2">
          {overdue > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:bg-red-500/25 dark:text-red-300">
              <AlertTriangle className="h-3 w-3" />
              {overdue} overdue
            </span>
          )}
          {soon > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-500/25 dark:text-amber-300">
              <Clock className="h-3 w-3" />
              {soon} due soon
            </span>
          )}
          <span className="text-xs tabular-nums text-muted-foreground">
            {doneCount}/{items.length} done
          </span>
        </span>
      </header>

      <HeaderFields
        fields={FH_SECTION_FIELDS[section.key]}
        idPrefix={`fh-${section.key}`}
        shipment={shipment}
        readOnly={readOnly}
        onSave={onSaveHeader}
      />

      <div>
        {items.map(({ def, item }) => (
          <ItemRow
            key={item.id}
            item={item}
            def={def}
            now={now}
            users={users}
            usersLoading={usersLoading}
            readOnly={readOnly}
            onPatch={(patch) => onPatchItem(item.id, patch)}
          />
        ))}
      </div>
    </section>
  )
}
