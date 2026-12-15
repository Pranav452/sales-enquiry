import { NextRequest, NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { getProfile, getSessionUser } from "@/lib/auth/session"
import { friendlyDbError, getPool } from "@/lib/mssql/client"
import { pagedQuery, readPaging, readSearch } from "@/lib/mssql/paginate"
import { fhRef, istNow } from "@/lib/constants/freehand"
import {
  CHECKLIST_T, SHIPMENTS_T, bindVc, likeLiteral, mapSummary, openItem, prepareCreate, shipmentCols, visibility,
} from "@/lib/mssql/freehand"

const SEARCH_COLS = [
  "BOOKING_NO", "SHIPPER", "CONSIGNEE", "VESSEL", "VOYAGE", "SHIPPING_LINE", "POL", "POD",
  "ENQ_REF_NO", "JOB_NO", "SB_NO", "CONTAINER_NOS",
]

const VIEWS = new Set(["ongoing", "overdue", "completed", "cancelled", "all"])

// ─── GET /api/freehand ────────────────────────────────────────
// { data: FhShipmentSummary[], total, page, limit }
export async function GET(request: NextRequest) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  try {
    const sp = request.nextUrl.searchParams
    const { page, limit } = readPaging(sp)
    const view = sp.get("view") ?? "ongoing"
    if (!VIEWS.has(view)) return NextResponse.json({ error: "Invalid view" }, { status: 400 })

    const pool = await getPool(auth.company)
    const req = pool.request()
    bindVc(req, "now", istNow())

    const conds: string[] = []
    const vis = visibility(req, auth, "s")
    if (vis) conds.push(vis)

    if (view === "ongoing") conds.push("s.SHIPMENT_STATUS = 'ONGOING'")
    else if (view === "overdue") conds.push("s.SHIPMENT_STATUS = 'ONGOING' AND ISNULL(p.items_overdue, 0) > 0")
    else if (view === "completed") conds.push("s.SHIPMENT_STATUS = 'COMPLETED'")
    else if (view === "cancelled") conds.push("s.SHIPMENT_STATUS = 'CANCELLED'")

    const person = readSearch(sp, "person", 50)
    if (person) {
      bindVc(req, "person", person)
      conds.push("s.SALES_PERSON = @person")
    }

    const q = readSearch(sp)
    if (q) {
      bindVc(req, "q", likeLiteral(q))
      conds.push(`(${SEARCH_COLS.map((c) => `s.${c} LIKE '%' + @q + '%'`).join(" OR ")})`)
    }

    const orderBy = view === "ongoing" || view === "overdue"
      ? "CASE WHEN s.ETD IS NULL THEN 1 ELSE 0 END, s.ETD ASC, s.ID DESC"
      : "s.ID DESC"

    // Progress per shipment in one grouped pass. next_due packs 'YYYY-MM-DD HH:mm|ITEM_KEY' so MIN
    // yields the earliest open deadline and its key together.
    const progress = `(
      SELECT SHIPMENT_ID,
             COUNT(*) AS items_total,
             SUM(CASE WHEN STATUS IN ('COMPLETED','NA') THEN 1 ELSE 0 END) AS items_done,
             SUM(CASE WHEN ${openItem("k")} AND DUE_AT IS NOT NULL AND DUE_AT < @now THEN 1 ELSE 0 END) AS items_overdue,
             MIN(CASE WHEN ${openItem("k")} AND DUE_AT IS NOT NULL THEN DUE_AT + '|' + ITEM_KEY END) AS next_due
      FROM ${CHECKLIST_T} k
      GROUP BY SHIPMENT_ID
    ) p`

    const { rows, total } = await pagedQuery<Record<string, unknown>>(req, {
      select: `${shipmentCols("s")},
        ISNULL(p.items_total, 0)   AS items_total,
        ISNULL(p.items_done, 0)    AS items_done,
        ISNULL(p.items_overdue, 0) AS items_overdue,
        LEFT(p.next_due, 16)       AS next_due_at,
        SUBSTRING(p.next_due, 18, 30) AS next_due_key`,
      from: `${SHIPMENTS_T} s LEFT JOIN ${progress} ON p.SHIPMENT_ID = s.ID`,
      where: conds.join(" AND ") || undefined,
      orderBy,
      page, limit,
    })

    return NextResponse.json({ data: rows.map(mapSummary), total, page, limit })
  } catch (err) {
    return NextResponse.json({ error: friendlyDbError(err) }, { status: 500 })
  }
}

// ─── POST /api/freehand ───────────────────────────────────────
// body: FhCreateInput → { id, ref }
export async function POST(request: NextRequest) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  try {
    // Display name for CREATED_BY_NAME (cached profile — no extra round trip in practice)
    const user = await getSessionUser()
    const profile = user ? await getProfile(user) : null
    const createdByName = profile?.full_name?.trim() || auth.email

    const pool = await getPool(auth.company)
    const req = pool.request()
    const prepared = prepareCreate(req, body, auth, createdByName)
    if ("error" in prepared) return NextResponse.json({ error: prepared.error }, { status: 400 })

    const result = await req.query(prepared.sql)
    const id = String(result.recordset[0].id)
    return NextResponse.json({ id, ref: fhRef(id) }, { status: 201 })
  } catch (err) {
    return NextResponse.json({ error: friendlyDbError(err) }, { status: 500 })
  }
}
