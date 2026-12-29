import { NextRequest, NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { getPool, sql } from "@/lib/mssql/client"
import { pagedQuery, readPaging } from "@/lib/mssql/paginate"
import { ensureContactsTableOnce } from "@/lib/mssql/contacts"
import { createCampaign, ownerWhere, promoError } from "@/lib/mssql/promotions"
import { pdfFileName, sanitizeSheet, sheetProblem, todayIST } from "@/lib/promotions"
import { readDraft, readFollowUp, readRecipients } from "@/lib/promotions-request"

export async function GET(req: NextRequest) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  try {
    const r = (await getPool(auth.company)).request()
    const where = ownerWhere(r, auth, "c")
    const { page, limit } = readPaging(req.nextUrl.searchParams)
    const { rows, total } = await pagedQuery(r, {
      select: `c.ID AS id, c.SHEET_TITLE AS sheet_title, c.SUBJECT AS subject, c.CREATED_AT AS created_at,
               c.FOLLOW_UP_DATE AS follow_up_date, c.SENDER_NAME AS sender_name, c.VALID_TO AS valid_to,
               ISNULL(n.total, 0) AS total, ISNULL(n.sent, 0) AS sent`,
      from: `[dbo].[TBL_PROMO_CAMPAIGNS] c OUTER APPLY (
               SELECT COUNT(*) AS total,
                 SUM(CASE WHEN STATUS = 'SENT' THEN 1 ELSE 0 END) AS sent
               FROM [dbo].[TBL_PROMO_RECIPIENTS] r WHERE r.CAMPAIGN_ID = c.ID) n`,
      where, orderBy: "c.ID DESC", page, limit,
    })
    return NextResponse.json({ data: rows, total, page, limit })
  } catch (err) {
    const e = promoError(err)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
}

/** Creates the campaign and its recipient list. Emails go out from the user's own mail app. */
export async function POST(req: NextRequest) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>
  let draft, recipients, followUp
  try {
    draft = readDraft(b)
    recipients = readRecipients(b.recipients)
    followUp = readFollowUp(b.follow_up_date, todayIST())
    if (!Number.isInteger(b.sheet_id)) throw new Error("Rate sheet missing.")
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 })
  }
  try {
    const pool = await getPool(auth.company)
    const r = pool.request().input("id", sql.Int, b.sheet_id as number)
    const res = await r.query<{ j: string }>(
      `SELECT s.SHEET_JSON AS j FROM [dbo].[TBL_PROMO_SHEETS] s WHERE s.ID = @id AND ${ownerWhere(r, auth, "s")}`)
    if (!res.recordset.length) return NextResponse.json({ error: "Rate sheet not found" }, { status: 404 })
    const sheet = sanitizeSheet(JSON.parse(res.recordset[0].j))
    const problem = sheetProblem(sheet, todayIST())
    if (problem) return NextResponse.json({ error: problem }, { status: 400 })

    const or = pool.request()
    const list = recipients.map((p, i) => { or.input(`e${i}`, sql.VarChar(200), p.email); return `@e${i}` })
    const out = await or.query<{ EMAIL: string }>(
      `SELECT EMAIL FROM [dbo].[TBL_PROMO_PEOPLE] WHERE OPTED_OUT = 1 AND EMAIL IN (${list.join(", ")})`)
    if (out.recordset.length) {
      return NextResponse.json({ error: `Marked "Do not email": ${out.recordset.map((o) => o.EMAIL).join(", ")}. Remove them first.` }, { status: 400 })
    }

    await ensureContactsTableOnce(pool, auth.company)
    const id = await createCampaign(pool, auth, {
      ...draft, recipients, sheet_id: b.sheet_id as number, sheet_title: sheet.title, valid_to: sheet.valid_to,
      follow_up_date: followUp, branch: typeof b.branch === "string" ? b.branch : null,
      pdf_name: pdfFileName(sheet.title),
    })
    return NextResponse.json({ id }, { status: 201 })
  } catch (err) {
    const e = promoError(err)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
}
