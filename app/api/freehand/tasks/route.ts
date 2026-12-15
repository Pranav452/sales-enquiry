import { NextRequest, NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { friendlyDbError, getPool } from "@/lib/mssql/client"
import { pagedQuery, readPaging, readSearch } from "@/lib/mssql/paginate"
import { FH_DUE_SOON_HOURS, istNow } from "@/lib/constants/freehand"
import {
  CHECKLIST_T, SHIPMENTS_T, bindVc, likeLiteral, mapTask, openItem, taskCols, visibility,
} from "@/lib/mssql/freehand"

const VIEWS = new Set(["open", "overdue", "due_soon", "mine"])

// ─── GET /api/freehand/tasks ──────────────────────────────────
// Open checklist items on ONGOING visible shipments → { data: FhTask[], total, page, limit }
export async function GET(request: NextRequest) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  try {
    const sp = request.nextUrl.searchParams
    const { page, limit } = readPaging(sp)
    const view = sp.get("view") ?? "open"
    if (!VIEWS.has(view)) return NextResponse.json({ error: "Invalid view" }, { status: 400 })

    const pool = await getPool(auth.company)
    const req = pool.request()

    const conds = [openItem("c"), "s.SHIPMENT_STATUS = 'ONGOING'"]
    const vis = visibility(req, auth, "s")
    if (vis) conds.push(vis)

    if (view === "overdue") {
      bindVc(req, "now", istNow())
      conds.push("c.DUE_AT IS NOT NULL AND c.DUE_AT < @now")
    } else if (view === "due_soon") {
      bindVc(req, "now", istNow())
      bindVc(req, "soon", istNow(FH_DUE_SOON_HOURS))
      conds.push("c.DUE_AT IS NOT NULL AND c.DUE_AT >= @now AND c.DUE_AT <= @soon")
    } else if (view === "mine") {
      bindVc(req, "me", auth.userId)
      conds.push("c.ASSIGNED_TO_ID = @me")
    }

    const q = readSearch(sp)
    if (q) {
      bindVc(req, "q", likeLiteral(q))
      conds.push("(s.BOOKING_NO LIKE '%' + @q + '%' OR s.SHIPPER LIKE '%' + @q + '%' OR s.VESSEL LIKE '%' + @q + '%' OR c.ASSIGNED_TO_NAME LIKE '%' + @q + '%')")
    }

    const { rows, total } = await pagedQuery<Record<string, unknown>>(req, {
      select: taskCols("c", "s"),
      from: `${CHECKLIST_T} c INNER JOIN ${SHIPMENTS_T} s ON s.ID = c.SHIPMENT_ID`,
      where: conds.join(" AND "),
      orderBy: "CASE WHEN c.DUE_AT IS NULL THEN 1 ELSE 0 END, c.DUE_AT ASC, s.ID DESC, c.SORT_ORDER ASC",
      page, limit,
    })

    return NextResponse.json({ data: rows.map(mapTask), total, page, limit })
  } catch (err) {
    return NextResponse.json({ error: friendlyDbError(err) }, { status: 500 })
  }
}
