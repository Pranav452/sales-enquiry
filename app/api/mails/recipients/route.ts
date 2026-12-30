import { NextRequest, NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { getPool, sql } from "@/lib/mssql/client"
import { pagedQuery, readPaging, readSearch } from "@/lib/mssql/paginate"
import { contactsCombinedSql, ensureContactsTableOnce, escapeLike } from "@/lib/mssql/contacts"
import { apiDbError } from "@/lib/mssql/owned"
import { allEmails } from "@/lib/mails"

/** Contacts and sales leads that have an email address, for the To field. */
export async function GET(req: NextRequest) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const admin = auth.role === "admin"
  try {
    const pool = await getPool(auth.company)
    await ensureContactsTableOnce(pool, auth.company)
    const r = pool.request()
    if (!admin) {
      r.input("userEmail", auth.email).input("userId", auth.userId)
      r.input("sp", sql.VarChar(50), (auth.salesperson ?? "").toUpperCase())
    }
    const mine = admin ? "" : "AND (l.CREATED_BY = @userId OR UPPER(l.SENT_BY) = @sp)"
    const leads = (name: string, person: string, email: string) => `
      SELECT ISNULL(l.${name}, ''), ${person}, ISNULL(l.${email}, ''), 'Lead'
      FROM [dbo].[TBL_SALES_LEADS] l WHERE l.${email} LIKE '%_@_%._%' ${mine}`
    let where = "x.email LIKE '%_@_%._%'"
    const q = readSearch(req.nextUrl.searchParams)
    if (q) {
      r.input("q", sql.NVarChar(300), `%${escapeLike(q)}%`)
      where += " AND (x.client_name LIKE @q OR x.contact_person LIKE @q OR x.email LIKE @q)"
    }
    const { page, limit } = readPaging(req.nextUrl.searchParams)
    // UNION (not UNION ALL) so the same person on several leads appears once.
    const { rows, total } = await pagedQuery<{ client_name: string; contact_person: string; email: string; source: string }>(r, {
      select: "x.client_name, x.contact_person, x.email, x.source",
      from: `(
        SELECT c.shipper_name AS client_name, c.contact_person, c.email, 'Contact' AS source
        FROM (${contactsCombinedSql(admin)}) c WHERE c.is_dead_lead = 0
        UNION ${leads("CONSIGNEE", "ISNULL(l.CONSIGNEE_CONTACT, '')", "CONSIGNEE_EMAIL")}
        UNION ${leads("AGENT_NAME", "''", "AGENT_EMAIL")}
      ) x`,
      where, orderBy: "x.client_name, x.source, x.email", page, limit,
    })
    return NextResponse.json({ data: rows.map((x) => ({ ...x, emails: allEmails(x.email) })), total, page, limit })
  } catch (err) {
    const e = apiDbError(err)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
}
