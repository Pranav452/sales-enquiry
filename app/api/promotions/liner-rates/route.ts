import { NextRequest, NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { getPool, sql } from "@/lib/mssql/client"
import { pagedQuery, readPaging, readSearch } from "@/lib/mssql/paginate"
import { escapeLike } from "@/lib/mssql/contacts"
import { promoError } from "@/lib/mssql/promotions"

/** Current liner rates to build a sheet from. FREIGHT_RATES is shared: manilal database only. */
export async function GET(req: NextRequest) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const sp = req.nextUrl.searchParams
  try {
    const r = (await getPool("manilal")).request()
    const conds = ["f.IS_ACTIVE = 1", "(f.VALID_TO IS NULL OR f.VALID_TO >= CONVERT(date, GETDATE()))"]
    const line = readSearch(sp, "line", 50)
    if (line) { r.input("line", sql.VarChar(50), line); conds.push("f.SHIPPING_LINE = @line") }
    const origin = readSearch(sp, "origin")
    if (origin) {
      r.input("origin", sql.VarChar(300), `%${escapeLike(origin)}%`)
      conds.push("(f.ORIGIN_PORT LIKE @origin OR f.ORIGIN_COUNTRY LIKE @origin)")
    }
    const q = readSearch(sp)
    if (q) {
      r.input("q", sql.VarChar(300), `%${escapeLike(q)}%`)
      conds.push("(f.DEST_PORT LIKE @q OR f.DEST_COUNTRY LIKE @q)")
    }
    const { page, limit } = readPaging(sp)
    const { rows, total } = await pagedQuery(r, {
      select: `f.PK_ID AS id, f.SHIPPING_LINE AS line, f.ORIGIN_PORT AS origin_port, f.DEST_PORT AS port,
               f.DEST_COUNTRY AS country, f.CURRENCY AS currency, f.RATE_20 AS rate_20, f.RATE_40 AS rate_40,
               CONVERT(varchar(10), f.VALID_TO, 120) AS valid_to, f.TRANSIT_DAYS AS transit_days,
               f.SURCHARGES AS surcharges, f.NOTES AS notes`,
      from: "[dbo].[FREIGHT_RATES] f", where: conds.join(" AND "),
      orderBy: "f.DEST_COUNTRY, f.DEST_PORT, f.RATE_20, f.PK_ID", page, limit,
    })
    return NextResponse.json({ data: rows, total, page, limit })
  } catch (err) {
    const e = promoError(err)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
}
