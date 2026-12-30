import { NextRequest, NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { getPool, sql } from "@/lib/mssql/client"
import { pagedQuery, readPaging, readSearch } from "@/lib/mssql/paginate"
import { ensureContactsTableOnce, escapeLike } from "@/lib/mssql/contacts"
import { apiDbError, ownerWhere, parseId } from "@/lib/mssql/owned"
import { allEmails, MAX_BODY, MAX_SUBJECT, MAX_TO, type MailRow, type MailTo } from "@/lib/mails"

/** Mail log, newest first. ?contact_id=N or ?lead_id=N limits it to one client. */
export async function GET(req: NextRequest) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const { page, limit } = readPaging(sp)
  const contact = parseId(sp.get("contact_id") ?? "")
  const lead = parseId(sp.get("lead_id") ?? "")
  try {
    const pool = await getPool(auth.company)
    const r = pool.request()
    let where = ownerWhere(r, auth, "m")
    const having = (cond: string) => ` AND EXISTS (SELECT 1 FROM [dbo].[TBL_MAIL_RECIPIENTS] t WHERE t.MAIL_ID = m.ID AND (${cond}))`
    if (contact) { r.input("contact", sql.Int, contact); where += having("t.CONTACT_ID = @contact") }
    if (lead) {
      // LEAD_ID holds the newest matching lead; a client's older leads match through the contact.
      r.input("lead", sql.Int, lead)
      where += having("t.LEAD_ID = @lead OR t.CONTACT_ID = (SELECT l.CONTACT_ID FROM [dbo].[TBL_SALES_LEADS] l WHERE l.ID = @lead)")
    }
    const q = readSearch(sp)
    if (q) {
      r.input("q", sql.NVarChar(300), `%${escapeLike(q)}%`)
      where += ` AND (m.SUBJECT LIKE @q OR m.SENDER_NAME LIKE @q ${having("t.CLIENT_NAME LIKE @q OR t.EMAIL LIKE @q").replace("AND", "OR")})`
    }
    const { rows, total } = await pagedQuery<Omit<MailRow, "recipients">>(r, {
      select: `m.ID AS id, m.SUBJECT AS subject, m.BODY AS body, m.SENDER_NAME AS sender_name,
               m.SENDER_EMAIL AS sender_email, m.CREATED_AT AS created_at`,
      from: "[dbo].[TBL_MAILS] m", where, orderBy: "m.ID DESC", page, limit,
    })
    const to = new Map<number, MailRow["recipients"]>()
    if (rows.length) {
      const res = await pool.request().query(`
        SELECT MAIL_ID AS mail_id, ISNULL(CLIENT_NAME, '') AS client_name, EMAIL AS email, CONTACT_ID AS contact_id, LEAD_ID AS lead_id
        FROM [dbo].[TBL_MAIL_RECIPIENTS] WHERE MAIL_ID IN (${rows.map((x) => Number(x.id)).join(",")}) ORDER BY ID`)
      for (const { mail_id, ...x } of res.recordset) to.set(mail_id, [...(to.get(mail_id) ?? []), x])
    }
    return NextResponse.json({ data: rows.map((x) => ({ ...x, recipients: to.get(x.id) ?? [] })), total, page, limit })
  } catch (err) {
    const e = apiDbError(err)
    // The log is also shown inside contacts and leads, which must keep working before setup.
    if (e.status === 503 && (contact || lead)) return NextResponse.json({ data: [], total: 0, page, limit })
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
}

function readMail(b: Record<string, unknown>): { subject: string; body: string; to: MailTo[] } {
  const subject = (typeof b.subject === "string" ? b.subject : "").replace(/\s+/g, " ").trim()
  const body = (typeof b.body === "string" ? b.body : "").trim()
  if (!subject || !body) throw new Error("Subject and message are required.")
  if (subject.length > MAX_SUBJECT || body.length > MAX_BODY) throw new Error("The subject or message is too long.")
  const to = new Map<string, MailTo>()
  for (const raw of Array.isArray(b.to) ? b.to : []) {
    const p = (raw ?? {}) as Record<string, unknown>
    const [email, ...more] = allEmails(typeof p.email === "string" ? p.email : "")
    if (!email || more.length) throw new Error("One of the email addresses is not valid.")
    const client_name = (typeof p.client_name === "string" ? p.client_name : "").trim().slice(0, 200)
    if (!to.has(email)) to.set(email, { client_name, email })
  }
  if (!to.size) throw new Error("Add at least one recipient.")
  if (to.size > MAX_TO) throw new Error(`Maximum ${MAX_TO} recipients per mail.`)
  return { subject, body, to: [...to.values()] }
}

const norm = (col: string) => `LOWER(LTRIM(RTRIM(${col})))`
/** True when a column holding one or several addresses contains t.EMAIL exactly. */
const holds = (col: string) =>
  `CHARINDEX(',' + t.EMAIL + ',', ',' + LOWER(REPLACE(REPLACE(REPLACE(ISNULL(${col}, ''), ';', ','), ' ', ','), '/', ',')) + ',') > 0`

/** Logs a mail and links each recipient to the matching contact and lead, by email first, then company. */
export async function POST(req: NextRequest) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  let mail
  try { mail = readMail((await req.json().catch(() => ({}))) as Record<string, unknown>) }
  catch (err) { return NextResponse.json({ error: (err as Error).message }, { status: 400 }) }
  const admin = auth.role === "admin"
  try {
    const pool = await getPool(auth.company)
    await ensureContactsTableOnce(pool, auth.company)
    const r = pool.request()
      .input("subject", sql.NVarChar(MAX_SUBJECT), mail.subject)
      .input("body", sql.NVarChar(sql.MAX), mail.body)
      .input("name", sql.NVarChar(100), auth.salesperson?.slice(0, 100) ?? null)
      .input("email", sql.VarChar(200), auth.email)
      .input("uid", sql.VarChar(100), auth.userId)
      .input("sp", sql.VarChar(50), (auth.salesperson ?? "").toUpperCase())
    const rows = mail.to.map((p, i) => {
      r.input(`c${i}`, sql.NVarChar(200), p.client_name || null)
      r.input(`e${i}`, sql.VarChar(200), p.email)
      return `SELECT @id, @c${i}, @e${i}`
    })
    const res = await r.query<{ id: number }>(`
      SET XACT_ABORT ON;
      BEGIN TRAN;
      DECLARE @id int;
      INSERT INTO [dbo].[TBL_MAILS] (SUBJECT, BODY, SENDER_NAME, SENDER_EMAIL, CREATED_BY)
      VALUES (@subject, @body, @name, @email, @uid);
      SET @id = CAST(SCOPE_IDENTITY() AS int);
      INSERT INTO [dbo].[TBL_MAIL_RECIPIENTS] (MAIL_ID, CLIENT_NAME, EMAIL) ${rows.join(" UNION ALL ")};

      UPDATE t SET CONTACT_ID = (
        SELECT TOP 1 c.ID FROM [dbo].[TBL_CONTACTS] c
        WHERE (${holds("c.EMAIL")} OR ${norm("c.SHIPPER_NAME")} = ${norm("t.CLIENT_NAME")})
          ${admin ? "" : "AND (c.CREATED_BY = @email OR c.CREATED_BY = @uid)"}
        ORDER BY CASE WHEN ${holds("c.EMAIL")} THEN 0 ELSE 1 END, c.ID DESC)
      FROM [dbo].[TBL_MAIL_RECIPIENTS] t WHERE t.MAIL_ID = @id;

      UPDATE t SET LEAD_ID = (
        SELECT TOP 1 l.ID FROM [dbo].[TBL_SALES_LEADS] l
        WHERE (${holds("l.CONSIGNEE_EMAIL")} OR ${holds("l.AGENT_EMAIL")} OR l.CONTACT_ID = t.CONTACT_ID
               OR ${norm("l.SHIPPER")} = ${norm("t.CLIENT_NAME")} OR ${norm("l.CONSIGNEE")} = ${norm("t.CLIENT_NAME")})
          ${admin ? "" : "AND (l.CREATED_BY = @uid OR UPPER(l.SENT_BY) = @sp)"}
        ORDER BY CASE WHEN ${holds("l.CONSIGNEE_EMAIL")} OR ${holds("l.AGENT_EMAIL")} THEN 0 ELSE 1 END, l.ID DESC)
      FROM [dbo].[TBL_MAIL_RECIPIENTS] t WHERE t.MAIL_ID = @id;
      COMMIT;
      SELECT @id AS id;`)
    return NextResponse.json({ id: res.recordset[0].id }, { status: 201 })
  } catch (err) {
    const e = apiDbError(err)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
}
