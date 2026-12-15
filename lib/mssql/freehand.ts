// Freehand Shipment Tracking — shared SQL fragments, validators and row mappers
// for app/api/freehand/** and the cut-off reminder cron.
// MSSQL 2008 R2 compatible (no OFFSET/FETCH, IIF, TRY_CONVERT, FORMAT, STRING_AGG).

import sql from "mssql"
import type { Request } from "mssql"
import type { AuthContext } from "@/lib/api-auth"
import {
  FH_GATE_IN_AT, FH_ITEMS, fhRef, isDateStr, isDueAtStr,
} from "@/lib/constants/freehand"
import type {
  FhChecklistItem, FhCreateInput, FhShipment, FhShipmentSummary, FhTask,
} from "@/lib/types/freehand"

export const SHIPMENTS_T = "[dbo].[TBL_FH_SHIPMENTS]"
export const CHECKLIST_T = "[dbo].[TBL_FH_CHECKLIST]"

/** Open item predicate on a checklist alias. */
export const openItem = (a = "c") => `${a}.STATUS NOT IN ('COMPLETED','NA')`

/** Bind a string param as VARCHAR (columns are VARCHAR — avoids implicit nvarchar conversion). */
export function bindVc(req: Request, name: string, value: string | null) {
  req.input(name, sql.VarChar, value)
}

/** Escape LIKE wildcards so the search is a plain substring match. */
export function likeLiteral(v: string): string {
  return v.replace(/\[/g, "[[]").replace(/%/g, "[%]").replace(/_/g, "[_]")
}

/** Positive integer from a route param, or null. */
export function parseId(v: string): number | null {
  return /^\d{1,9}$/.test(v) && Number(v) > 0 ? Number(v) : null
}

// ─── Visibility ───────────────────────────────────────────────
/**
 * WHERE fragment limiting shipments to the ones `auth` may see (binds @fh_uid / @fh_sp).
 * Returns "" for admins. `a` is the shipments alias.
 */
export function visibility(req: Request, auth: AuthContext, a = "s"): string {
  if (auth.role === "admin") return ""
  bindVc(req, "fh_uid", auth.userId)
  bindVc(req, "fh_sp", auth.salesperson ? auth.salesperson.trim().toUpperCase() : null)
  return `(${a}.CREATED_BY = @fh_uid OR UPPER(${a}.SALES_PERSON) = @fh_sp OR EXISTS (SELECT 1 FROM ${CHECKLIST_T} v WHERE v.SHIPMENT_ID = ${a}.ID AND v.ASSIGNED_TO_ID = @fh_uid))`
}

// ─── Column lists ─────────────────────────────────────────────
export function shipmentCols(a = "s"): string {
  return `
  CAST(${a}.ID AS varchar(20))        AS id,
  ${a}.SHIPMENT_STATUS                AS shipment_status,
  CAST(${a}.ENQ_ID AS varchar(20))    AS enq_id,
  ${a}.ENQ_REF_NO                     AS enq_ref_no,
  ${a}.JOB_NO                         AS job_no,
  ${a}.SHIPPER                        AS shipper,
  ${a}.CONSIGNEE                      AS consignee,
  ${a}.SALES_PERSON                   AS sales_person,
  ${a}.BRANCH                         AS branch,
  ${a}.SHIPPING_LINE                  AS shipping_line,
  ${a}.BOOKING_NO                     AS booking_no,
  ${a}.VESSEL                         AS vessel,
  ${a}.VOYAGE                         AS voyage,
  ${a}.ETD                            AS etd,
  ${a}.ETA                            AS eta,
  ${a}.POL                            AS pol,
  ${a}.POD                            AS pod,
  ${a}.CONTAINER_TYPE                 AS container_type,
  ${a}.CONTAINER_QTY                  AS container_qty,
  ${a}.CONTAINER_NOS                  AS container_nos,
  ${a}.STUFFING_LOCATION              AS stuffing_location,
  ${a}.SB_NO                          AS sb_no,
  ${a}.GATE_IN_AT                     AS gate_in_at,
  ${a}.NOTES                          AS notes,
  ${a}.CREATED_BY                     AS created_by,
  ${a}.CREATED_BY_NAME                AS created_by_name,
  CONVERT(varchar(10), ${a}.CREATED_AT, 120) AS created_at,
  CONVERT(varchar(16), ${a}.UPDATED_AT, 120) AS updated_at`
}

export function itemCols(a = "c"): string {
  return `
  CAST(${a}.ID AS varchar(20))          AS id,
  CAST(${a}.SHIPMENT_ID AS varchar(20)) AS shipment_id,
  ${a}.ITEM_KEY                         AS item_key,
  ${a}.SORT_ORDER                       AS sort_order,
  ${a}.STATUS                           AS status,
  ${a}.DONE_DATE                        AS done_date,
  ${a}.DUE_AT                           AS due_at,
  ${a}.ASSIGNED_TO_ID                   AS assigned_to_id,
  ${a}.ASSIGNED_TO_NAME                 AS assigned_to_name,
  ${a}.REMARKS                          AS remarks,
  CONVERT(varchar(16), ${a}.UPDATED_AT, 120) AS updated_at`
}

/** Item columns + the shipment columns a task row needs (task `id` stays the item id). */
export function taskCols(c = "c", s = "s"): string {
  return `${itemCols(c)},
  ${s}.BOOKING_NO      AS booking_no,
  ${s}.SHIPPER         AS shipper,
  ${s}.SHIPPING_LINE   AS shipping_line,
  ${s}.VESSEL          AS vessel,
  ${s}.VOYAGE          AS voyage,
  ${s}.ETD             AS etd,
  ${s}.POL             AS pol,
  ${s}.POD             AS pod,
  ${s}.SHIPMENT_STATUS AS shipment_status`
}

// ─── Row mappers ──────────────────────────────────────────────
type Row = Record<string, unknown>

export function mapShipment(r: Row): FhShipment {
  const row = r as unknown as FhShipment
  return { ...row, ref: fhRef(row.id), container_qty: row.container_qty == null ? null : Number(row.container_qty) }
}

export function mapSummary(r: Row): FhShipmentSummary {
  const s = mapShipment(r)
  return {
    ...s,
    items_total: Number(r.items_total ?? 0),
    items_done: Number(r.items_done ?? 0),
    items_overdue: Number(r.items_overdue ?? 0),
    next_due_at: (r.next_due_at as string | null) ?? null,
    next_due_key: (r.next_due_key as string | null) ?? null,
  }
}

export function mapItem(r: Row): FhChecklistItem {
  const row = r as unknown as FhChecklistItem
  return { ...row, sort_order: Number(row.sort_order) }
}

export function mapTask(r: Row): FhTask {
  const t = mapItem(r) as unknown as FhTask
  return { ...t, ref: fhRef(t.shipment_id) }
}

/** SELECT header + items for one shipment id (@id) — two result sets. `gate` is an extra WHERE term (visibility / @n > 0). */
export function detailSelects(gate: string): string {
  const g = gate ? ` AND ${gate}` : ""
  return `
    SELECT ${shipmentCols("s")} FROM ${SHIPMENTS_T} s WHERE s.ID = @id${g};
    SELECT ${itemCols("c")} FROM ${CHECKLIST_T} c
    WHERE c.SHIPMENT_ID = @id${gate ? ` AND EXISTS (SELECT 1 FROM ${SHIPMENTS_T} s WHERE s.ID = c.SHIPMENT_ID AND ${gate})` : ""}
    ORDER BY c.SORT_ORDER;`
}

// ─── Field specs / validation ────────────────────────────────
type FieldKind = "str" | "date" | "int" | "id" | "gate"
interface FieldSpec { key: string; col: string; kind: FieldKind; max?: number }

/** Header fields editable via PATCH (and accepted on create where in FhCreateInput). */
export const HEADER_FIELDS: FieldSpec[] = [
  { key: "enq_id",            col: "ENQ_ID",            kind: "id" },
  { key: "enq_ref_no",        col: "ENQ_REF_NO",        kind: "str", max: 50 },
  { key: "job_no",            col: "JOB_NO",            kind: "str", max: 50 },
  { key: "shipper",           col: "SHIPPER",           kind: "str", max: 200 },
  { key: "consignee",         col: "CONSIGNEE",         kind: "str", max: 200 },
  { key: "sales_person",      col: "SALES_PERSON",      kind: "str", max: 50 },
  { key: "branch",            col: "BRANCH",            kind: "str", max: 20 },
  { key: "shipping_line",     col: "SHIPPING_LINE",     kind: "str", max: 100 },
  { key: "booking_no",        col: "BOOKING_NO",        kind: "str", max: 50 },
  { key: "vessel",            col: "VESSEL",            kind: "str", max: 100 },
  { key: "voyage",            col: "VOYAGE",            kind: "str", max: 30 },
  { key: "etd",               col: "ETD",               kind: "date" },
  { key: "eta",               col: "ETA",               kind: "date" },
  { key: "pol",               col: "POL",               kind: "str", max: 100 },
  { key: "pod",               col: "POD",               kind: "str", max: 100 },
  { key: "container_type",    col: "CONTAINER_TYPE",    kind: "str", max: 30 },
  { key: "container_qty",     col: "CONTAINER_QTY",     kind: "int" },
  { key: "container_nos",     col: "CONTAINER_NOS",     kind: "str", max: 500 },
  { key: "stuffing_location", col: "STUFFING_LOCATION", kind: "str", max: 200 },
  { key: "sb_no",             col: "SB_NO",             kind: "str", max: 50 },
  { key: "gate_in_at",        col: "GATE_IN_AT",        kind: "gate" },
  { key: "notes",             col: "NOTES",             kind: "str", max: 1000 },
]
/** Fields allowed on create (FhCreateInput minus the create-only extras handled separately). */
const CREATE_KEYS = new Set([
  "enq_id", "enq_ref_no", "job_no", "shipper", "consignee", "sales_person", "branch", "shipping_line",
  "booking_no", "vessel", "voyage", "etd", "eta", "pol", "pod", "container_type", "container_qty", "notes",
])
const GATE_VALUES = new Set<string>(FH_GATE_IN_AT.map((g) => g.value))

/** Validate + normalise one field. Returns { v } (value or null) or { err }. */
function cleanField(f: FieldSpec, raw: unknown): { v: string | number | null } | { err: string } {
  if (raw === null || raw === undefined || raw === "") return { v: null }
  switch (f.kind) {
    case "str": {
      if (typeof raw !== "string" && typeof raw !== "number") return { err: `Invalid ${f.key}` }
      const t = String(raw).trim()
      return { v: t ? t.slice(0, f.max ?? 255) : null }
    }
    case "date":
      return isDateStr(raw) ? { v: raw } : { err: `${f.key} must be YYYY-MM-DD` }
    case "int": {
      const n = Number(raw)
      return Number.isInteger(n) && n >= 0 && n <= 1_000_000 ? { v: n } : { err: `${f.key} must be a whole number` }
    }
    case "id": {
      const n = Number(raw)
      return Number.isInteger(n) && n > 0 && n <= 2_147_483_647 ? { v: n } : { err: `Invalid ${f.key}` }
    }
    case "gate":
      return typeof raw === "string" && GATE_VALUES.has(raw) ? { v: raw } : { err: "gate_in_at must be PORT or CFS" }
  }
}

function sqlType(f: FieldSpec) {
  return f.kind === "int" || f.kind === "id" ? sql.Int : sql.VarChar
}

function cleanDueAt(raw: unknown, name: string): { v: string | null } | { err: string } {
  if (raw === null || raw === undefined || raw === "") return { v: null }
  return isDueAtStr(raw) ? { v: raw } : { err: `${name} must be YYYY-MM-DD HH:mm` }
}

// ─── Create ──────────────────────────────────────────────────
/**
 * Single batch: insert shipment + 16 checklist rows in one transaction, returns { id }.
 * Binds everything on `req`. Returns { error } on validation failure.
 */
export function prepareCreate(
  req: Request, body: Partial<FhCreateInput> | null, auth: AuthContext, createdByName: string,
): { error: string } | { sql: string } {
  if (!body || typeof body !== "object") return { error: "Invalid body" }
  const b = body as Record<string, unknown>

  const bookingNo = typeof b.booking_no === "string" ? b.booking_no.trim() : ""
  if (!bookingNo) return { error: "booking_no is required" }
  if (bookingNo.length > 50) return { error: "booking_no must be 50 characters or fewer" }

  const cols: string[] = []
  const vals: string[] = []
  for (const f of HEADER_FIELDS) {
    if (!CREATE_KEYS.has(f.key)) continue
    const raw = f.key === "booking_no" ? bookingNo : b[f.key]
    const c = cleanField(f, raw)
    if ("err" in c) return { error: c.err }
    req.input(`h_${f.key}`, sqlType(f), c.v)
    cols.push(f.col)
    vals.push(`@h_${f.key}`)
  }

  const bookingDate = b.booking_conf_date
  if (bookingDate != null && bookingDate !== "" && !isDateStr(bookingDate)) return { error: "booking_conf_date must be YYYY-MM-DD" }
  const si = cleanDueAt(b.si_cutoff, "si_cutoff");     if ("err" in si) return { error: si.err }
  const vgm = cleanDueAt(b.vgm_cutoff, "vgm_cutoff"); if ("err" in vgm) return { error: vgm.err }
  const gate = cleanDueAt(b.gate_cutoff, "gate_cutoff"); if ("err" in gate) return { error: gate.err }

  const assignId = typeof b.assign_all_to_id === "string" && b.assign_all_to_id.trim() ? b.assign_all_to_id.trim().slice(0, 100) : null
  const assignName = assignId && typeof b.assign_all_to_name === "string" && b.assign_all_to_name.trim()
    ? b.assign_all_to_name.trim().slice(0, 100) : null

  bindVc(req, "booking_date", bookingDate ? (bookingDate as string) : null)
  bindVc(req, "si_due", si.v)
  bindVc(req, "vgm_due", vgm.v)
  bindVc(req, "gate_due", gate.v)
  bindVc(req, "assign_id", assignId)
  bindVc(req, "assign_name", assignName)
  bindVc(req, "created_by", auth.userId)
  bindVc(req, "created_by_name", createdByName.slice(0, 100))

  const dueFor: Record<string, string> = {
    SI_SUBMISSION: "@si_due", VGM_SUBMISSION: "@vgm_due", GATE_IN: "@gate_due",
  }
  const itemRows = FH_ITEMS.map((it, i) => {
    const booked = it.key === "BOOKING_CONFIRMED"
    const status = booked ? "CASE WHEN @booking_date IS NULL THEN 'PENDING' ELSE 'COMPLETED' END" : "'PENDING'"
    const done = booked ? "@booking_date" : "NULL"
    return `(@sid, '${it.key}', ${i + 1}, ${status}, ${done}, ${dueFor[it.key] ?? "NULL"}, @assign_id, @assign_name, @now)`
  })

  return {
    sql: `
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    BEGIN TRAN;
      DECLARE @now datetime;
      SET @now = GETDATE();
      INSERT INTO ${SHIPMENTS_T} (SHIPMENT_STATUS, ${cols.join(", ")}, CREATED_BY, CREATED_BY_NAME, CREATED_AT, UPDATED_AT)
      VALUES ('ONGOING', ${vals.join(", ")}, @created_by, @created_by_name, @now, @now);
      DECLARE @sid int;
      SET @sid = SCOPE_IDENTITY();
      INSERT INTO ${CHECKLIST_T} (SHIPMENT_ID, ITEM_KEY, SORT_ORDER, STATUS, DONE_DATE, DUE_AT, ASSIGNED_TO_ID, ASSIGNED_TO_NAME, UPDATED_AT)
      VALUES
        ${itemRows.join(",\n        ")};
    COMMIT TRAN;
    SELECT CAST(@sid AS varchar(20)) AS id;`,
  }
}

// ─── Header patch ────────────────────────────────────────────
/**
 * Single batch: update header (+ optional ONGOING/CANCELLED status), return detail (two result sets,
 * empty header when not visible). Binds on `req` (including @id).
 */
export function prepareHeaderPatch(
  req: Request, auth: AuthContext, id: number, body: Record<string, unknown> | null,
): { error: string } | { sql: string } {
  if (!body || typeof body !== "object") return { error: "Invalid body" }
  const sets: string[] = []

  for (const f of HEADER_FIELDS) {
    if (!(f.key in body)) continue
    const c = cleanField(f, body[f.key])
    if ("err" in c) return { error: c.err }
    if (f.key === "booking_no" && c.v == null) return { error: "booking_no cannot be blank" }
    req.input(`h_${f.key}`, sqlType(f), c.v)
    sets.push(`s.${f.col} = @h_${f.key}`)
  }

  if ("shipment_status" in body && body.shipment_status != null) {
    const st = body.shipment_status
    if (st === "CANCELLED") {
      sets.push("s.SHIPMENT_STATUS = 'CANCELLED'")
    } else if (st === "ONGOING") {
      // Reopen: stays COMPLETED if every checkpoint is already closed
      sets.push(`s.SHIPMENT_STATUS = CASE WHEN NOT EXISTS (SELECT 1 FROM ${CHECKLIST_T} x WHERE x.SHIPMENT_ID = s.ID AND ${openItem("x")}) THEN 'COMPLETED' ELSE 'ONGOING' END`)
    } else {
      return { error: "shipment_status must be ONGOING or CANCELLED" }
    }
  }
  sets.push("s.UPDATED_AT = GETDATE()")

  req.input("id", sql.Int, id)
  const vis = visibility(req, auth, "s")
  return {
    sql: `
    SET NOCOUNT ON;
    DECLARE @n int;
    UPDATE s SET ${sets.join(", ")} FROM ${SHIPMENTS_T} s WHERE s.ID = @id${vis ? ` AND ${vis}` : ""};
    SET @n = @@ROWCOUNT;
    ${detailSelects("@n > 0")}`,
  }
}

// ─── Item patch ──────────────────────────────────────────────
const ITEM_STATUSES = new Set(["PENDING", "IN_PROGRESS", "COMPLETED", "NA"])

/**
 * Single batch: update item, recompute shipment status, return { item, shipment_status } rows
 * (two result sets; empty when the item is not found / not visible). Binds on `req`.
 */
export function prepareItemPatch(
  req: Request, auth: AuthContext, shipmentId: number, itemId: number, body: Record<string, unknown> | null, today: string,
): { error: string } | { sql: string } {
  if (!body || typeof body !== "object") return { error: "Invalid body" }
  const sets: string[] = []

  const status = body.status
  if (status !== undefined) {
    if (typeof status !== "string" || !ITEM_STATUSES.has(status)) return { error: "Invalid status" }
    bindVc(req, "status", status)
    sets.push("c.STATUS = @status")
  }

  const hasDone = "done_date" in body
  let done: string | null = null
  if (hasDone && body.done_date != null && body.done_date !== "") {
    if (!isDateStr(body.done_date)) return { error: "done_date must be YYYY-MM-DD" }
    done = body.done_date
  }
  if (hasDone && done) {
    bindVc(req, "done", done)
    sets.push("c.DONE_DATE = @done")
  } else if (status === "COMPLETED") {
    bindVc(req, "today", today)
    sets.push(hasDone ? "c.DONE_DATE = @today" : "c.DONE_DATE = ISNULL(c.DONE_DATE, @today)")
  } else if (status === "PENDING" || status === "IN_PROGRESS" || hasDone) {
    sets.push("c.DONE_DATE = NULL")
  }

  if ("due_at" in body) {
    const d = cleanDueAt(body.due_at, "due_at")
    if ("err" in d) return { error: d.err }
    bindVc(req, "due", d.v)
    sets.push("c.DUE_AT = @due")
  }
  if ("assigned_to_id" in body) {
    const v = typeof body.assigned_to_id === "string" && body.assigned_to_id.trim() ? body.assigned_to_id.trim().slice(0, 100) : null
    bindVc(req, "aid", v)
    sets.push("c.ASSIGNED_TO_ID = @aid")
  }
  if ("assigned_to_name" in body) {
    const v = typeof body.assigned_to_name === "string" && body.assigned_to_name.trim() ? body.assigned_to_name.trim().slice(0, 100) : null
    bindVc(req, "aname", v)
    sets.push("c.ASSIGNED_TO_NAME = @aname")
  }
  if ("remarks" in body) {
    const r = body.remarks
    if (r != null && typeof r !== "string") return { error: "Invalid remarks" }
    const t = typeof r === "string" ? r.trim() : ""
    if (t.length > 1000) return { error: "remarks must be 1000 characters or fewer" }
    bindVc(req, "remarks", t || null)
    sets.push("c.REMARKS = @remarks")
  }
  sets.push("c.UPDATED_BY = @uid", "c.UPDATED_AT = @now")
  bindVc(req, "uid", auth.userId)

  req.input("sid", sql.Int, shipmentId)
  req.input("iid", sql.Int, itemId)
  const vis = visibility(req, auth, "s")

  return {
    sql: `
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @now datetime, @n int;
    SET @now = GETDATE();
    BEGIN TRAN;
      UPDATE c SET ${sets.join(", ")}
      FROM ${CHECKLIST_T} c
      INNER JOIN ${SHIPMENTS_T} s ON s.ID = c.SHIPMENT_ID
      WHERE c.ID = @iid AND c.SHIPMENT_ID = @sid${vis ? ` AND ${vis}` : ""};
      SET @n = @@ROWCOUNT;
      UPDATE s SET s.UPDATED_AT = @now,
        s.SHIPMENT_STATUS = CASE
          WHEN s.SHIPMENT_STATUS = 'CANCELLED' THEN 'CANCELLED'
          WHEN NOT EXISTS (SELECT 1 FROM ${CHECKLIST_T} x WHERE x.SHIPMENT_ID = s.ID AND ${openItem("x")}) THEN 'COMPLETED'
          ELSE 'ONGOING' END
      FROM ${SHIPMENTS_T} s WHERE s.ID = @sid AND @n > 0;
    COMMIT TRAN;
    SELECT ${itemCols("c")} FROM ${CHECKLIST_T} c WHERE c.ID = @iid AND @n > 0;
    SELECT SHIPMENT_STATUS AS shipment_status FROM ${SHIPMENTS_T} WHERE ID = @sid AND @n > 0;`,
  }
}
