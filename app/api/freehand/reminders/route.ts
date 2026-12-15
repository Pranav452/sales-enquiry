import { NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { friendlyDbError, getPool } from "@/lib/mssql/client"
import { FH_DUE_SOON_HOURS, istNow } from "@/lib/constants/freehand"
import {
  CHECKLIST_T, SHIPMENTS_T, bindVc, mapTask, openItem, taskCols, visibility,
} from "@/lib/mssql/freehand"

// ─── GET /api/freehand/reminders ──────────────────────────────
// Header bell (polled every 5 min): overdue + due within FH_DUE_SOON_HOURS, TOP 30, earliest first.
export async function GET() {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  try {
    const pool = await getPool(auth.company)
    const req = pool.request()
    bindVc(req, "soon", istNow(FH_DUE_SOON_HOURS))

    const conds = [openItem("c"), "s.SHIPMENT_STATUS = 'ONGOING'", "c.DUE_AT IS NOT NULL", "c.DUE_AT <= @soon"]
    const vis = visibility(req, auth, "s")
    if (vis) {
      conds.push(vis)
      conds.push("(c.ASSIGNED_TO_ID = @fh_uid OR c.ASSIGNED_TO_ID IS NULL)")
    }

    const result = await req.query(`
      SELECT TOP 30 ${taskCols("c", "s")}
      FROM ${CHECKLIST_T} c
      INNER JOIN ${SHIPMENTS_T} s ON s.ID = c.SHIPMENT_ID
      WHERE ${conds.join(" AND ")}
      ORDER BY c.DUE_AT ASC, s.ID DESC, c.SORT_ORDER ASC`)

    return NextResponse.json(result.recordset.map(mapTask))
  } catch (err) {
    return NextResponse.json({ error: friendlyDbError(err) }, { status: 500 })
  }
}
