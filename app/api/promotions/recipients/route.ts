import { NextRequest, NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { getPool, sql } from "@/lib/mssql/client"
import { pagedQuery, readPaging, readSearch } from "@/lib/mssql/paginate"
import { contactsCombinedSql, ensureContactsTableOnce, escapeLike } from "@/lib/mssql/contacts"
import { promoError } from "@/lib/mssql/promotions"
import { firstEmail, splitTitle } from "@/lib/promotions"

/** Contacts (plus Activity Tracker clients) that have an email and are not dead leads. */
export async function GET(req: NextRequest) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const isAdmin = auth.role === "admin"
  try {
    const pool = await getPool(auth.company)
    await ensureContactsTableOnce(pool, auth.company)
    const r = pool.request()
    if (!isAdmin) {
      r.input("userEmail", auth.email)
      r.input("userId", auth.userId)
    }
    let where = "x.is_dead_lead = 0 AND x.email LIKE '%_@_%._%'"
    const q = readSearch(req.nextUrl.searchParams)
    if (q) {
      r.input("q", sql.NVarChar(300), `%${escapeLike(q)}%`)
      where += " AND (x.shipper_name LIKE @q OR x.contact_person LIKE @q OR x.email LIKE @q OR x.pol LIKE @q OR x.pod LIKE @q)"
    }
    const { page, limit } = readPaging(req.nextUrl.searchParams)
    const { rows, total } = await pagedQuery<{
      id: string; client_name: string; contact_person: string; email: string; pod: string; stage: string
    }>(r, {
      select: "x.id, x.shipper_name AS client_name, x.contact_person, x.email, x.pod, x.stage",
      from: `(${contactsCombinedSql(isAdmin)}) x`,
      where, orderBy: "x.shipper_name, x.id", page, limit,
    })

    // Saved titles, opt-outs and last send, looked up for this page's addresses only.
    const people = rows.map((row) => ({ ...row, email: firstEmail(row.email) }))
    const emails = [...new Set(people.map((p) => p.email).filter(Boolean))]
    const saved = new Map<string, { title: string | null; name: string | null; opted_out: boolean; last_sent: Date | null }>()
    if (emails.length) {
      const pr = pool.request()
      const src = emails.map((e, i) => { pr.input(`e${i}`, sql.VarChar(200), e); return `SELECT @e${i} AS EMAIL` })
      const res = await pr.query(`
        SELECT s.EMAIL AS email, p.TITLE AS title, p.CONTACT_PERSON AS name, ISNULL(p.OPTED_OUT, 0) AS opted_out,
               (SELECT MAX(r.SENT_AT) FROM [dbo].[TBL_PROMO_RECIPIENTS] r WHERE r.EMAIL = s.EMAIL) AS last_sent
        FROM (${src.join(" UNION ALL ")}) s
        LEFT JOIN [dbo].[TBL_PROMO_PEOPLE] p ON p.EMAIL = s.EMAIL`)
      for (const x of res.recordset) saved.set(x.email, x)
    }
    const data = people.map((p) => {
      const s = saved.get(p.email)
      const own = splitTitle(p.contact_person)
      return {
        ...p,
        title: s?.title ?? own.title,
        contact_person: s?.name ?? own.name,
        opted_out: !!s?.opted_out,
        last_sent: s?.last_sent ?? null,
      }
    })
    return NextResponse.json({ data, total, page, limit })
  } catch (err) {
    const e = promoError(err)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
}

/** Set or clear the "do not send rate emails" flag for an address. */
export async function PATCH(req: NextRequest) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const b = (await req.json().catch(() => ({}))) as { email?: string; opted_out?: boolean }
  const email = firstEmail(b.email)
  if (!email || typeof b.opted_out !== "boolean") {
    return NextResponse.json({ error: "email and opted_out are required" }, { status: 400 })
  }
  try {
    await (await getPool(auth.company)).request()
      .input("email", sql.VarChar(200), email)
      .input("out", sql.Bit, b.opted_out)
      .input("uid", sql.VarChar(100), auth.userId)
      .query(`
        UPDATE [dbo].[TBL_PROMO_PEOPLE] SET OPTED_OUT = @out, UPDATED_BY = @uid, UPDATED_AT = GETUTCDATE() WHERE EMAIL = @email;
        IF @@ROWCOUNT = 0
          INSERT INTO [dbo].[TBL_PROMO_PEOPLE] (EMAIL, OPTED_OUT, UPDATED_BY) VALUES (@email, @out, @uid);`)
    return NextResponse.json({ ok: true })
  } catch (err) {
    const e = promoError(err)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
}
