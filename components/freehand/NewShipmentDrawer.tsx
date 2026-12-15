"use client"

import { useRef, useState, type FormEvent, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import * as Dialog from "@radix-ui/react-dialog"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Link2, Loader2, Search, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Combobox } from "@/components/ui/combobox"
import { useUser } from "@/components/layout/UserContext"
import { useDebounced } from "@/lib/hooks/usePagedList"
import {
  BRANCHES,
  CONTAINER_TYPES,
  LINKS_SALES_PERSONS,
  MANILAL_SALES_PERSONS,
  PORT_CITIES,
  SHIPPING_LINES,
  expandPortCity,
} from "@/lib/constants/dropdowns"
import { FH_DUE_SOON_HOURS, inputToDueAt, istToday } from "@/lib/constants/freehand"
import type { FhCreateInput } from "@/lib/types/freehand"
import { errMsg, fhFetch, useCreateShipment, useFhUsers } from "./freehand-queries"
import { fieldLabel, selectClass, textareaClass } from "./freehand-ui"

// ─── Form model ────────────────────────────────────────────────

interface FormState {
  booking_no: string
  booking_conf_date: string
  shipping_line: string
  vessel: string
  voyage: string
  etd: string
  eta: string
  pol: string
  pod: string
  container_type: string
  container_qty: string
  shipper: string
  consignee: string
  sales_person: string
  branch: string
  job_no: string
  /** datetime-local values ('YYYY-MM-DDTHH:mm') */
  si_cutoff: string
  vgm_cutoff: string
  gate_cutoff: string
  assignee_id: string
  notes: string
}

type Key = keyof FormState

interface LinkedEnquiry { id: string; ref: string }

/** GET /api/enquiries/[id] — only the fields used for prefill. */
interface EnquiryPrefill {
  enq_ref_no: string | null
  pol: string | null
  pod: string | null
  container_type: string | null
  shipper: string | null
  consignee: string | null
  sales_person: string | null
  branch: string | null
  job_invoice_no: string | null
}

const nn = (v: string) => (v.trim() ? v.trim() : null)

/** Keep a stored value selectable even when it is not in the fixed list. */
const withCurrent = (list: readonly string[], v: string) => (v && !list.includes(v) ? [v, ...list] : list)

// ─── Small layout pieces ───────────────────────────────────────

function Field({ label, required, hint, className, children }: {
  label: string
  required?: boolean
  hint?: string
  className?: string
  children: ReactNode
}) {
  return (
    <label className={cn("block space-y-1.5", className)}>
      <span className={fieldLabel}>
        {label}
        {required && <span className="ml-0.5 text-destructive">*</span>}
      </span>
      {children}
      {hint && <span className="block text-[11px] leading-snug text-muted-foreground">{hint}</span>}
    </label>
  )
}

function Group({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-1">
        <span className="block text-sm font-semibold text-foreground">{title}</span>
        {description && <span className="mt-0.5 block text-xs text-muted-foreground">{description}</span>}
      </legend>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </fieldset>
  )
}

// ─── Enquiry typeahead ─────────────────────────────────────────

function EnquiryPicker({ onPick, disabled }: { onPick: (e: LinkedEnquiry) => void; disabled?: boolean }) {
  const [text, setText] = useState("")
  const [open, setOpen] = useState(false)
  const q = useDebounced(text.trim(), 300)
  const enabled = q.length >= 2

  const results = useQuery({
    queryKey: ["/api/chat/enquiry-search", q],
    queryFn: ({ signal }) =>
      fhFetch<{ id: number | string; ref_no: string }[]>(`/api/chat/enquiry-search?q=${encodeURIComponent(q)}`, { signal }),
    enabled,
    staleTime: 60_000,
  })
  const rows = enabled ? (results.data ?? []) : []

  function pick(r: { id: number | string; ref_no: string }) {
    onPick({ id: String(r.id), ref: r.ref_no })
    setText("")
    setOpen(false)
  }

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={text}
        disabled={disabled}
        onChange={(e) => { setText(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            if (rows[0]) pick(rows[0])
          }
          if (e.key === "Escape") setOpen(false)
        }}
        placeholder="Type an enquiry ref no, e.g. BOM/2612"
        aria-label="Search enquiries by ref no"
        className="pl-8"
      />
      {open && enabled && (
        <div className="absolute z-50 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-border bg-popover py-1 shadow-md">
          {results.isFetching && rows.length === 0 ? (
            <p className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" /> Searching...
            </p>
          ) : rows.length === 0 ? (
            <p className="px-3 py-2 text-xs text-muted-foreground">
              {results.error ? errMsg(results.error, "Search failed") : "No matching enquiries."}
            </p>
          ) : (
            rows.map((r) => (
              <button
                key={String(r.id)}
                type="button"
                onMouseDown={(e) => { e.preventDefault(); pick(r) }}
                className="block w-full px-3 py-1.5 text-left font-mono text-xs text-foreground hover:bg-accent"
              >
                {r.ref_no}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}

// ─── Form ──────────────────────────────────────────────────────

function NewShipmentForm({ onClose }: { onClose: () => void }) {
  const user = useUser()
  const router = useRouter()
  const qc = useQueryClient()
  const users = useFhUsers()
  const create = useCreateShipment()

  const [form, setForm] = useState<FormState>(() => ({
    booking_no: "",
    booking_conf_date: istToday(),
    shipping_line: "",
    vessel: "",
    voyage: "",
    etd: "",
    eta: "",
    pol: "",
    pod: "",
    container_type: "",
    container_qty: "",
    shipper: "",
    consignee: "",
    sales_person: user?.salesperson ?? "",
    branch: user?.branch ?? "",
    job_no: "",
    si_cutoff: "",
    vgm_cutoff: "",
    gate_cutoff: "",
    assignee_id: "",
    notes: "",
  }))
  const touched = useRef(new Set<Key>())
  /** Bumped on every link / unlink so a slow prefill for an older pick is ignored. */
  const linkSeq = useRef(0)
  const [enquiry, setEnquiry] = useState<LinkedEnquiry | null>(null)
  const [prefilling, setPrefilling] = useState(false)
  const [prefillNote, setPrefillNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const set = (k: Key) => (v: string) => {
    touched.current.add(k)
    setForm((f) => ({ ...f, [k]: v }))
  }

  const salesPersons = user?.company === "links" ? LINKS_SALES_PERSONS : MANILAL_SALES_PERSONS

  async function linkEnquiry(e: LinkedEnquiry) {
    const seq = ++linkSeq.current
    setEnquiry(e)
    setPrefillNote(null)
    setPrefilling(true)
    try {
      const enq = await qc.fetchQuery({
        queryKey: ["freehand", "enquiry-prefill", e.id],
        queryFn: ({ signal }) => fhFetch<EnquiryPrefill>(`/api/enquiries/${encodeURIComponent(e.id)}`, { signal }),
        staleTime: 60_000,
      })
      if (seq !== linkSeq.current) return
      const fill: Partial<Record<Key, string | null>> = {
        pol: enq.pol ? expandPortCity(enq.pol) : null,
        pod: enq.pod ? expandPortCity(enq.pod) : null,
        container_type: enq.container_type,
        shipper: enq.shipper,
        consignee: enq.consignee,
        sales_person: enq.sales_person,
        branch: enq.branch,
        job_no: enq.job_invoice_no,
      }
      // Fields the user already typed into are kept.
      const patch: Partial<FormState> = {}
      for (const [k, v] of Object.entries(fill) as [Key, string | null][]) {
        const val = (v ?? "").trim()
        if (val && !touched.current.has(k)) patch[k] = val
      }
      const filled = Object.keys(patch).length
      if (filled > 0) setForm((f) => ({ ...f, ...patch }))
      if (enq.enq_ref_no && enq.enq_ref_no !== e.ref) setEnquiry({ id: e.id, ref: enq.enq_ref_no })
      setPrefillNote(
        filled > 0
          ? `Filled ${filled} field${filled === 1 ? "" : "s"} from the enquiry. Anything you had typed was kept.`
          : "Nothing new to fill in from this enquiry.",
      )
    } catch (err) {
      if (seq === linkSeq.current) setPrefillNote(`Linked, but the enquiry details could not be loaded: ${errMsg(err)}`)
    } finally {
      if (seq === linkSeq.current) setPrefilling(false)
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const booking = form.booking_no.trim()
    if (!booking) {
      setError("Booking number is required.")
      return
    }
    const qty = form.container_qty.trim() ? Number.parseInt(form.container_qty, 10) : null
    if (qty !== null && (!Number.isFinite(qty) || qty < 0)) {
      setError("Quantity must be a whole number.")
      return
    }
    if (form.etd && form.eta && form.eta < form.etd) {
      setError("ETA cannot be before ETD.")
      return
    }
    const assignee = users.data?.find((u) => u.id === form.assignee_id) ?? null

    const body: FhCreateInput = {
      booking_no: booking,
      enq_id: enquiry?.id ?? null,
      enq_ref_no: enquiry?.ref ?? null,
      job_no: nn(form.job_no),
      shipper: nn(form.shipper),
      consignee: nn(form.consignee),
      sales_person: nn(form.sales_person),
      branch: nn(form.branch),
      shipping_line: nn(form.shipping_line),
      vessel: nn(form.vessel),
      voyage: nn(form.voyage),
      etd: nn(form.etd),
      eta: nn(form.eta),
      pol: nn(form.pol),
      pod: nn(form.pod),
      container_type: nn(form.container_type),
      container_qty: qty,
      notes: nn(form.notes),
      booking_conf_date: nn(form.booking_conf_date),
      si_cutoff: inputToDueAt(form.si_cutoff),
      vgm_cutoff: inputToDueAt(form.vgm_cutoff),
      gate_cutoff: inputToDueAt(form.gate_cutoff),
      assign_all_to_id: assignee?.id ?? null,
      assign_all_to_name: assignee?.name ?? null,
    }

    create.mutate(body, {
      onSuccess: ({ id }) => {
        onClose()
        router.push(`/freehand/${id}`)
      },
      onError: (err) => setError(errMsg(err, "Could not create the shipment")),
    })
  }

  const busy = create.isPending

  return (
    <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-7 overflow-y-auto px-5 py-5">
        {/* Enquiry link */}
        <fieldset className="space-y-2">
          <legend className="mb-1">
            <span className="block text-sm font-semibold text-foreground">Link enquiry</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              Optional. Picks up shipper, consignee, POL / POD, equipment and sales person from the enquiry.
            </span>
          </legend>
          {enquiry ? (
            <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-muted/40 px-3 py-2">
              <span className="flex min-w-0 items-center gap-2 text-sm">
                <Link2 className="h-3.5 w-3.5 shrink-0 text-primary" />
                <span className="truncate font-mono text-xs text-foreground">{enquiry.ref}</span>
                {prefilling && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
              </span>
              <button
                type="button"
                onClick={() => { linkSeq.current++; setEnquiry(null); setPrefillNote(null); setPrefilling(false) }}
                className="shrink-0 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              >
                Unlink
              </button>
            </div>
          ) : (
            <EnquiryPicker onPick={linkEnquiry} disabled={busy} />
          )}
          {prefillNote && <p className="text-xs text-muted-foreground">{prefillNote}</p>}
        </fieldset>

        <Group title="Booking">
          <Field label="Booking number" required>
            <Input value={form.booking_no} onChange={(e) => set("booking_no")(e.target.value)} maxLength={50} autoFocus placeholder="e.g. MEDUXY123456" />
          </Field>
          <Field label="Booking confirmation date" hint="Marks 'Booking confirmation' as completed. Clear it if the booking is not confirmed yet.">
            <Input type="date" value={form.booking_conf_date} onChange={(e) => set("booking_conf_date")(e.target.value)} />
          </Field>
          <Field label="Shipping line">
            <Combobox value={form.shipping_line} onChange={set("shipping_line")} options={SHIPPING_LINES} placeholder="Search or type a line" />
          </Field>
          <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-3">
            <Field label="Vessel">
              <Input value={form.vessel} onChange={(e) => set("vessel")(e.target.value)} maxLength={100} />
            </Field>
            <Field label="Voyage">
              <Input value={form.voyage} onChange={(e) => set("voyage")(e.target.value)} maxLength={30} />
            </Field>
          </div>
          <Field label="ETD">
            <Input type="date" value={form.etd} onChange={(e) => set("etd")(e.target.value)} />
          </Field>
          <Field label="ETA">
            <Input type="date" value={form.eta} min={form.etd || undefined} onChange={(e) => set("eta")(e.target.value)} />
          </Field>
        </Group>

        <Group title="Route and equipment">
          <Field label="POL">
            <Combobox value={form.pol} onChange={set("pol")} options={PORT_CITIES} placeholder="Port of loading" />
          </Field>
          <Field label="POD">
            <Combobox value={form.pod} onChange={set("pod")} options={PORT_CITIES} placeholder="Port of discharge" />
          </Field>
          <Field label="Container type">
            <select value={form.container_type} onChange={(e) => set("container_type")(e.target.value)} className={selectClass}>
              <option value="">Select</option>
              {withCurrent(CONTAINER_TYPES, form.container_type).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Quantity">
            <Input type="number" inputMode="numeric" min={0} step={1} value={form.container_qty} onChange={(e) => set("container_qty")(e.target.value)} />
          </Field>
        </Group>

        <Group title="Parties and references">
          <Field label="Shipper">
            <Input value={form.shipper} onChange={(e) => set("shipper")(e.target.value)} maxLength={200} />
          </Field>
          <Field label="Consignee">
            <Input value={form.consignee} onChange={(e) => set("consignee")(e.target.value)} maxLength={200} />
          </Field>
          <Field label="Sales person">
            <Combobox value={form.sales_person} onChange={set("sales_person")} options={salesPersons} placeholder="Search sales person" />
          </Field>
          <Field label="Branch">
            <select value={form.branch} onChange={(e) => set("branch")(e.target.value)} className={selectClass}>
              <option value="">Select</option>
              {withCurrent(BRANCHES, form.branch).map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </Field>
          <Field label="Job number">
            <Input value={form.job_no} onChange={(e) => set("job_no")(e.target.value)} maxLength={50} />
          </Field>
        </Group>

        <Group
          title="Cut-offs"
          description={`Times are IST. Open activities show in the notification bell from ${FH_DUE_SOON_HOURS} hours before their cut-off, and turn red once it passes.`}
        >
          <Field label="SI cut-off">
            <Input type="datetime-local" value={form.si_cutoff} onChange={(e) => set("si_cutoff")(e.target.value)} />
          </Field>
          <Field label="VGM cut-off">
            <Input type="datetime-local" value={form.vgm_cutoff} onChange={(e) => set("vgm_cutoff")(e.target.value)} />
          </Field>
          <Field label="Gate-in cut-off">
            <Input type="datetime-local" value={form.gate_cutoff} onChange={(e) => set("gate_cutoff")(e.target.value)} />
          </Field>
        </Group>

        <Group title="Responsibility">
          <Field label="Default responsible person" hint="Applied to every activity. You can change it per activity later.">
            <select
              value={form.assignee_id}
              onChange={(e) => set("assignee_id")(e.target.value)}
              className={selectClass}
              disabled={users.isPending}
            >
              <option value="">{users.isPending ? "Loading people..." : "Nobody yet"}</option>
              {(users.data ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}{u.id === user?.id ? " (you)" : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Notes" className="sm:col-span-2">
            <textarea
              value={form.notes}
              onChange={(e) => set("notes")(e.target.value)}
              rows={3}
              maxLength={1000}
              className={textareaClass}
              placeholder="Anything the team should know about this shipment"
            />
          </Field>
        </Group>
      </div>

      <div className="flex shrink-0 flex-col gap-2 border-t border-border bg-background px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <p role={error ? "alert" : undefined} className={cn("min-h-4 text-xs", error ? "text-destructive" : "text-muted-foreground")}>
          {error ?? "The 16-point checklist is created with the shipment."}
        </p>
        <div className="flex shrink-0 justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || prefilling}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Create shipment
          </Button>
        </div>
      </div>
    </form>
  )
}

// ─── Drawer ────────────────────────────────────────────────────

/** Right-side drawer for registering a new freehand booking. State resets every time it opens. */
export function NewShipmentDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[720px] flex-col border-l border-border bg-background shadow-2xl focus:outline-none">
          <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border px-5">
            <div className="min-w-0">
              <Dialog.Title className="truncate text-base font-medium leading-none text-foreground">New freehand shipment</Dialog.Title>
              <Dialog.Description className="mt-1 truncate text-xs text-muted-foreground">
                Register a confirmed booking to start its checklist.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>
          <NewShipmentForm onClose={onClose} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
