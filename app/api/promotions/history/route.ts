import { NextRequest, NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { getPool, sql } from "@/lib/mssql/client"
import { ownerWhere, parseId, promoError } from "@/lib/mssql/promotions"

/** Rate sheets emailed to one contact or lead: ?contact_id=N or ?lead_id=N */
export async function GET(req: NextRequest) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const contact = parseId(req.nextUrl.searchParams.get("contact_id") ?? "")
  const lead = parseId(req.nextUrl.searchParams.get("lead_id") ?? "")
  if (!contact && !lead) return NextResponse.json({ error: "contact_id or lead_id required" }, { status: 400 })
  try {
    const r = (await getPool(auth.company)).request().input("id", sql.Int, contact ?? lead)
    // LEAD_ID stores the newest matching lead; older leads of the same contact match through CONTACT_ID.
    const match = contact
      ? "r.CONTACT_ID = @id"
      : "(r.LEAD_ID = @id OR r.CONTACT_ID = (SELECT l.CONTACT_ID FROM [dbo].[TBL_SALES_LEADS] l WHERE l.ID = @id))"
    const res = await r.query(`
      SELECT TOP 20 r.ID AS id, c.ID AS campaign_id, c.SHEET_TITLE AS sheet_title, r.EMAIL AS email, r.SENT_AT AS sent_at,
             a.STATUS AS follow_status, a.REMINDER_DATE AS reminder_date, a.REMINDER_DONE AS reminder_done
      FROM [dbo].[TBL_PROMO_RECIPIENTS] r
      JOIN [dbo].[TBL_PROMO_CAMPAIGNS] c ON c.ID = r.CAMPAIGN_ID
      LEFT JOIN [dbo].[TBL_CALLS_VISITS] a ON a.ID = r.ACTIVITY_ID
      WHERE ${match} AND r.STATUS = 'SENT' AND ${ownerWhere(r, auth, "c")}
      ORDER BY r.SENT_AT DESC`)
    return NextResponse.json(res.recordset)
  } catch (err) {
    const e = promoError(err)
    // Shown inside existing pages, which must keep working before the tables exist.
    if (e.status === 503) return NextResponse.json([])
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
}
