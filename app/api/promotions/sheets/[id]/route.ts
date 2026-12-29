import { NextRequest, NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { getPool, sql } from "@/lib/mssql/client"
import { ownerWhere, parseId, promoError } from "@/lib/mssql/promotions"
import { sanitizeSheet } from "@/lib/promotions"

type Ctx = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, { params }: Ctx) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 })
  try {
    const r = (await getPool(auth.company)).request().input("id", sql.Int, id)
    const res = await r.query<{ j: string }>(
      `SELECT s.SHEET_JSON AS j FROM [dbo].[TBL_PROMO_SHEETS] s WHERE s.ID = @id AND ${ownerWhere(r, auth, "s")}`)
    if (!res.recordset.length) return NextResponse.json({ error: "Rate sheet not found" }, { status: 404 })
    return NextResponse.json({ id, sheet: sanitizeSheet(JSON.parse(res.recordset[0].j)) })
  } catch (err) {
    const e = promoError(err)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
}

export async function PUT(req: NextRequest, { params }: Ctx) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 })
  const sheet = sanitizeSheet(await req.json().catch(() => null))
  if (!sheet.title) return NextResponse.json({ error: "Give the rate sheet a title." }, { status: 400 })
  try {
    const r = (await getPool(auth.company)).request()
      .input("id", sql.Int, id)
      .input("title", sql.NVarChar(150), sheet.title)
      .input("vf", sql.VarChar(10), sheet.valid_from || null)
      .input("vt", sql.VarChar(10), sheet.valid_to || null)
      .input("n", sql.Int, sheet.items.length)
      .input("json", sql.NVarChar(sql.MAX), JSON.stringify(sheet))
    const res = await r.query(`
      UPDATE s SET TITLE = @title, VALID_FROM = @vf, VALID_TO = @vt, ITEM_COUNT = @n,
                   SHEET_JSON = @json, UPDATED_AT = GETUTCDATE()
      FROM [dbo].[TBL_PROMO_SHEETS] s WHERE s.ID = @id AND ${ownerWhere(r, auth, "s")}`)
    if (!res.rowsAffected[0]) return NextResponse.json({ error: "Rate sheet not found" }, { status: 404 })
    return NextResponse.json({ id })
  } catch (err) {
    const e = promoError(err)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 })
  try {
    // Campaigns keep their own title and PDF, so sent history is unaffected.
    const r = (await getPool(auth.company)).request().input("id", sql.Int, id)
    const res = await r.query(
      `DELETE s FROM [dbo].[TBL_PROMO_SHEETS] s WHERE s.ID = @id AND ${ownerWhere(r, auth, "s")}`)
    if (!res.rowsAffected[0]) return NextResponse.json({ error: "Rate sheet not found" }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    const e = promoError(err)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
}
