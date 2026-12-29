import { NextRequest, NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { getPool, sql } from "@/lib/mssql/client"
import { pagedQuery, readPaging, readSearch } from "@/lib/mssql/paginate"
import { escapeLike } from "@/lib/mssql/contacts"
import { ownerWhere, promoError } from "@/lib/mssql/promotions"
import { sanitizeSheet } from "@/lib/promotions"

export async function GET(req: NextRequest) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  try {
    const pool = await getPool(auth.company)
    const r = pool.request()
    let where = ownerWhere(r, auth, "s")
    const q = readSearch(req.nextUrl.searchParams)
    if (q) {
      r.input("q", sql.NVarChar(300), `%${escapeLike(q)}%`)
      where += " AND s.TITLE LIKE @q"
    }
    const { page, limit } = readPaging(req.nextUrl.searchParams)
    const { rows, total } = await pagedQuery(r, {
      select: `s.ID AS id, s.TITLE AS title, s.VALID_TO AS valid_to, s.ITEM_COUNT AS item_count,
               s.CREATED_NAME AS created_name, s.UPDATED_AT AS updated_at`,
      from: "[dbo].[TBL_PROMO_SHEETS] s", where, orderBy: "s.ID DESC", page, limit,
    })
    return NextResponse.json({ data: rows, total, page, limit })
  } catch (err) {
    const e = promoError(err)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
}

export async function POST(req: NextRequest) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const sheet = sanitizeSheet(await req.json().catch(() => null))
  if (!sheet.title) return NextResponse.json({ error: "Give the rate sheet a title." }, { status: 400 })
  try {
    const pool = await getPool(auth.company)
    const res = await pool.request()
      .input("title", sql.NVarChar(150), sheet.title)
      .input("vf", sql.VarChar(10), sheet.valid_from || null)
      .input("vt", sql.VarChar(10), sheet.valid_to || null)
      .input("n", sql.Int, sheet.items.length)
      .input("json", sql.NVarChar(sql.MAX), JSON.stringify(sheet))
      .input("uid", sql.VarChar(100), auth.userId)
      .input("name", sql.NVarChar(100), (auth.salesperson ?? auth.email).slice(0, 100))
      .query<{ ID: number }>(`
        INSERT INTO [dbo].[TBL_PROMO_SHEETS]
          (TITLE, VALID_FROM, VALID_TO, ITEM_COUNT, SHEET_JSON, CREATED_BY, CREATED_NAME)
        OUTPUT inserted.ID VALUES (@title, @vf, @vt, @n, @json, @uid, @name)`)
    return NextResponse.json({ id: res.recordset[0].ID }, { status: 201 })
  } catch (err) {
    const e = promoError(err)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
}
