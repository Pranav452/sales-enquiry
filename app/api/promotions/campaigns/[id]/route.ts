import { NextRequest, NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { getPool, sql } from "@/lib/mssql/client"
import { pagedQuery, readPaging, readSearch } from "@/lib/mssql/paginate"
import { ownerWhere, parseId, promoError } from "@/lib/mssql/promotions"

type Ctx = { params: Promise<{ id: string }> }

/** ?pdf=1 → the sent PDF · ?page=N → recipients · otherwise the campaign with its counts */
export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 })
  const sp = req.nextUrl.searchParams
  try {
    const pool = await getPool(auth.company)
    const r = pool.request().input("id", sql.Int, id)
    const head = await r.query(`
      SELECT c.ID AS id, c.SHEET_TITLE AS sheet_title, c.SUBJECT AS subject, c.BODY AS body, c.CREATED_AT AS created_at,
             c.FOLLOW_UP_DATE AS follow_up_date, c.SENDER_NAME AS sender_name, c.VALID_TO AS valid_to,
             (SELECT COUNT(*) FROM [dbo].[TBL_PROMO_RECIPIENTS] r WHERE r.CAMPAIGN_ID = c.ID) AS total,
             (SELECT COUNT(*) FROM [dbo].[TBL_PROMO_RECIPIENTS] r WHERE r.CAMPAIGN_ID = c.ID AND STATUS = 'SENT') AS sent
      FROM [dbo].[TBL_PROMO_CAMPAIGNS] c WHERE c.ID = @id AND ${ownerWhere(r, auth, "c")}`)
    if (!head.recordset.length) return NextResponse.json({ error: "Campaign not found" }, { status: 404 })

    if (sp.has("pdf")) {
      const res = await pool.request().input("cid", sql.Int, id).query<{ pdf: Buffer; name: string }>(
        `SELECT PDF_DATA AS pdf, PDF_NAME AS name FROM [dbo].[TBL_PROMO_CAMPAIGNS] WHERE ID = @cid`)
      const file = res.recordset[0]
      return new NextResponse(new Uint8Array(file.pdf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${file.name.replace(/[^\w.-]/g, "_")}"`,
          "X-Content-Type-Options": "nosniff",
        },
      })
    }
    if (!sp.has("page")) return NextResponse.json(head.recordset[0])

    const lr = pool.request().input("cid", sql.Int, id)
    let where = "r.CAMPAIGN_ID = @cid"
    const status = readSearch(sp, "status", 10)
    if (status) { lr.input("st", sql.VarChar(10), status); where += " AND r.STATUS = @st" }
    const { page, limit } = readPaging(sp)
    const { rows, total } = await pagedQuery(lr, {
      select: `r.ID AS id, r.CLIENT_NAME AS client_name, ISNULL(r.TITLE, '') AS title,
               ISNULL(r.CONTACT_PERSON, '') AS contact_person, r.EMAIL AS email, r.STATUS AS status,
               r.SENT_AT AS sent_at, r.CONTACT_ID AS contact_id, r.LEAD_ID AS lead_id, a.ID AS activity_id,
               a.STATUS AS follow_status, a.REMINDER_DATE AS reminder_date, a.REMINDER_DONE AS reminder_done,
               (SELECT MAX(v.ACTIVITY_DATE) FROM [dbo].[TBL_CALLS_VISITS] v
                WHERE v.CLIENT_NAME = r.CLIENT_NAME AND v.ID > a.ID AND v.ACTIVITY_TYPE <> 'RATE_EMAIL') AS last_activity`,
      from: `[dbo].[TBL_PROMO_RECIPIENTS] r LEFT JOIN [dbo].[TBL_CALLS_VISITS] a ON a.ID = r.ACTIVITY_ID`,
      where, orderBy: "r.STATUS, r.CLIENT_NAME, r.ID", page, limit,
    })
    return NextResponse.json({ data: rows, total, page, limit })
  } catch (err) {
    const e = promoError(err)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
}
