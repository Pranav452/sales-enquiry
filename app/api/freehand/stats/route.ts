import { NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { friendlyDbError, getPool } from "@/lib/mssql/client"
import { FH_DUE_SOON_HOURS, istNow } from "@/lib/constants/freehand"
import { CHECKLIST_T, SHIPMENTS_T, bindVc, openItem, visibility } from "@/lib/mssql/freehand"
import type { FhStats } from "@/lib/types/freehand"

// ─── GET /api/freehand/stats ──────────────────────────────────
export async function GET() {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  try {
    const pool = await getPool(auth.company)
    const req = pool.request()
    bindVc(req, "now", istNow())
    bindVc(req, "soon", istNow(FH_DUE_SOON_HOURS))
    bindVc(req, "me", auth.userId)
    const vis = visibility(req, auth, "s")

    const result = await req.query(`
      SELECT
        SUM(CASE WHEN s.SHIPMENT_STATUS = 'ONGOING'   THEN 1 ELSE 0 END) AS ongoing,
        SUM(CASE WHEN s.SHIPMENT_STATUS = 'COMPLETED' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN s.SHIPMENT_STATUS = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled,
        SUM(CASE WHEN s.SHIPMENT_STATUS = 'ONGOING' THEN ISNULL(p.overdue, 0) ELSE 0 END)  AS overdue_tasks,
        SUM(CASE WHEN s.SHIPMENT_STATUS = 'ONGOING' THEN ISNULL(p.due_soon, 0) ELSE 0 END) AS due_soon_tasks,
        SUM(CASE WHEN s.SHIPMENT_STATUS = 'ONGOING' THEN ISNULL(p.open_n, 0) ELSE 0 END)   AS open_tasks,
        SUM(CASE WHEN s.SHIPMENT_STATUS = 'ONGOING' THEN ISNULL(p.mine, 0) ELSE 0 END)     AS my_open_tasks
      FROM ${SHIPMENTS_T} s
      LEFT JOIN (
        SELECT c.SHIPMENT_ID,
               COUNT(*) AS open_n,
               SUM(CASE WHEN c.DUE_AT IS NOT NULL AND c.DUE_AT < @now THEN 1 ELSE 0 END) AS overdue,
               SUM(CASE WHEN c.DUE_AT IS NOT NULL AND c.DUE_AT >= @now AND c.DUE_AT <= @soon THEN 1 ELSE 0 END) AS due_soon,
               SUM(CASE WHEN c.ASSIGNED_TO_ID = @me THEN 1 ELSE 0 END) AS mine
        FROM ${CHECKLIST_T} c
        WHERE ${openItem("c")}
        GROUP BY c.SHIPMENT_ID
      ) p ON p.SHIPMENT_ID = s.ID
      ${vis ? `WHERE ${vis}` : ""}`)

    const r = result.recordset[0] ?? {}
    const n = (k: string) => Number(r[k] ?? 0)
    const out: FhStats = {
      ongoing: n("ongoing"), completed: n("completed"), cancelled: n("cancelled"),
      overdue_tasks: n("overdue_tasks"), due_soon_tasks: n("due_soon_tasks"),
      open_tasks: n("open_tasks"), my_open_tasks: n("my_open_tasks"),
    }
    return NextResponse.json(out)
  } catch (err) {
    return NextResponse.json({ error: friendlyDbError(err) }, { status: 500 })
  }
}
