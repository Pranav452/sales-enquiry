import sql from "mssql"
import type { AuthContext } from "@/lib/api-auth"
import { friendlyDbError } from "@/lib/mssql/client"
import type { Person } from "@/lib/promotions"

export const RATE_EMAIL = "RATE_EMAIL"

export function promoError(err: unknown): { error: string; status: number } {
  const msg = err instanceof Error ? err.message : String(err)
  if (/Invalid object name.*TBL_PROMO_/i.test(msg)) {
    return { error: "Rate Promotions is not set up yet: run scripts/promo-schema.sql on this company's database.", status: 503 }
  }
  console.error("[promotions]", msg)
  return { error: friendlyDbError(err), status: 500 }
}

/** Admins see everything; others see what they created. Binds @uid when needed. */
export function ownerWhere(r: sql.Request, auth: AuthContext, alias: string): string {
  if (auth.role === "admin") return "1 = 1"
  r.input("uid", sql.VarChar(100), auth.userId)
  return `${alias}.CREATED_BY = @uid`
}

export function parseId(v: string): number | null {
  return /^\d{1,9}$/.test(v) ? Number(v) : null
}

const norm = (col: string) => `LOWER(LTRIM(RTRIM(${col})))`

/**
 * Creates the campaign and its recipients in one transaction, then links each
 * recipient to the matching contact and lead by company name.
 */
export async function createCampaign(
  pool: sql.ConnectionPool,
  auth: AuthContext,
  c: {
    sheet_id: number; sheet_title: string; valid_to: string; subject: string; body: string
    follow_up_date: string | null; sender_name: string; branch: string | null
    pdf_name: string; pdf: Buffer; recipients: Person[]
  },
): Promise<number> {
  const tx = new sql.Transaction(pool)
  await tx.begin()
  try {
    const head = await new sql.Request(tx)
      .input("sheet_id", sql.Int, c.sheet_id)
      .input("sheet_title", sql.NVarChar(150), c.sheet_title)
      .input("valid_to", sql.VarChar(10), c.valid_to)
      .input("subject", sql.NVarChar(250), c.subject)
      .input("body", sql.NVarChar(sql.MAX), c.body)
      .input("follow_up", sql.VarChar(10), c.follow_up_date)
      .input("sender", sql.NVarChar(100), c.sender_name)
      .input("sp", sql.VarChar(15), auth.salesperson?.slice(0, 15) ?? null)
      .input("branch", sql.VarChar(10), c.branch?.slice(0, 10) ?? null)
      .input("pdf_name", sql.NVarChar(150), c.pdf_name)
      .input("pdf", sql.VarBinary(sql.MAX), c.pdf)
      .input("uid", sql.VarChar(100), auth.userId)
      .query<{ ID: number }>(`
        INSERT INTO [dbo].[TBL_PROMO_CAMPAIGNS]
          (SHEET_ID, SHEET_TITLE, VALID_TO, SUBJECT, BODY, FOLLOW_UP_DATE, SENDER_NAME,
           SALES_PERSON, BRANCH, PDF_NAME, PDF_DATA, CREATED_BY)
        OUTPUT inserted.ID
        VALUES (@sheet_id, @sheet_title, @valid_to, @subject, @body, @follow_up, @sender,
                @sp, @branch, @pdf_name, @pdf, @uid)
      `)
    const id = head.recordset[0].ID

    for (let at = 0; at < c.recipients.length; at += 100) {
      const r = new sql.Request(tx).input("cid", sql.Int, id).input("uid", sql.VarChar(100), auth.userId)
      const rows = c.recipients.slice(at, at + 100).map((p, i) => {
        r.input(`c${i}`, sql.NVarChar(200), p.client_name)
        r.input(`t${i}`, sql.VarChar(10), p.title || null)
        r.input(`n${i}`, sql.NVarChar(100), p.contact_person || null)
        r.input(`e${i}`, sql.VarChar(200), p.email)
        return `SELECT @c${i} AS C, @t${i} AS T, @n${i} AS N, @e${i} AS E`
      })
      await r.query(`
        DECLARE @src TABLE (C nvarchar(200), T varchar(10), N nvarchar(100), E varchar(200));
        INSERT INTO @src ${rows.join(" UNION ALL ")};

        INSERT INTO [dbo].[TBL_PROMO_RECIPIENTS] (CAMPAIGN_ID, CLIENT_NAME, TITLE, CONTACT_PERSON, EMAIL)
        SELECT @cid, C, T, N, E FROM @src;

        -- Remember names and titles for next time; never touches OPTED_OUT.
        UPDATE p SET TITLE = s.T, CONTACT_PERSON = s.N, UPDATED_BY = @uid, UPDATED_AT = GETUTCDATE()
        FROM [dbo].[TBL_PROMO_PEOPLE] p JOIN @src s ON s.E = p.EMAIL;
        INSERT INTO [dbo].[TBL_PROMO_PEOPLE] (EMAIL, TITLE, CONTACT_PERSON, UPDATED_BY)
        SELECT s.E, s.T, s.N, @uid FROM @src s
        WHERE NOT EXISTS (SELECT 1 FROM [dbo].[TBL_PROMO_PEOPLE] p WHERE p.EMAIL = s.E);
      `)
    }

    const admin = auth.role === "admin"
    const link = new sql.Request(tx).input("cid", sql.Int, id)
    if (!admin) {
      link.input("uid", sql.VarChar(100), auth.userId)
      link.input("email", sql.VarChar(200), auth.email)
      link.input("sp", sql.VarChar(50), (auth.salesperson ?? "").toUpperCase())
    }
    await link.query(`
      UPDATE r SET CONTACT_ID = (
        SELECT TOP 1 c.ID FROM [dbo].[TBL_CONTACTS] c
        WHERE ${norm("c.SHIPPER_NAME")} = ${norm("r.CLIENT_NAME")}
          ${admin ? "" : "AND (c.CREATED_BY = @email OR c.CREATED_BY = @uid)"}
        ORDER BY c.ID DESC)
      FROM [dbo].[TBL_PROMO_RECIPIENTS] r WHERE r.CAMPAIGN_ID = @cid;

      UPDATE r SET LEAD_ID = (
        SELECT TOP 1 l.ID FROM [dbo].[TBL_SALES_LEADS] l
        WHERE (l.CONTACT_ID = r.CONTACT_ID OR ${norm("l.SHIPPER")} = ${norm("r.CLIENT_NAME")})
          ${admin ? "" : "AND (l.CREATED_BY = @uid OR UPPER(l.SENT_BY) = @sp)"}
        ORDER BY l.ID DESC)
      FROM [dbo].[TBL_PROMO_RECIPIENTS] r WHERE r.CAMPAIGN_ID = @cid;
    `)
    await tx.commit()
    return id
  } catch (err) {
    await tx.rollback().catch(() => {})
    throw err
  }
}

/**
 * Marks one email as sent and writes its tracker row, or undoes both.
 * Safe to call twice: the row lock and status check make repeats a no-op.
 */
export async function setRecipientSent(pool: sql.ConnectionPool, recipientId: number, sent: boolean): Promise<void> {
  await pool.request().input("rid", sql.Int, recipientId).query(sent ? `
    SET XACT_ABORT ON;
    BEGIN TRAN;
    IF EXISTS (SELECT 1 FROM [dbo].[TBL_PROMO_RECIPIENTS] WITH (UPDLOCK, ROWLOCK) WHERE ID = @rid AND STATUS = 'PENDING')
    BEGIN
      INSERT INTO [dbo].[TBL_CALLS_VISITS]
        (ACTIVITY_DATE, ACTIVITY_TYPE, SALES_PERSON, BRANCH, CLIENT_NAME, CONTACT_PERSON, EMAIL,
         MODE, STATUS, NOTES, POINTS, REMINDER_DATE, REMINDER_DONE, CREATED_BY, CREATED_AT, UPDATED_AT)
      SELECT CONVERT(varchar(10), DATEADD(minute, 330, GETUTCDATE()), 120), '${RATE_EMAIL}',
             c.SALES_PERSON, c.BRANCH, r.CLIENT_NAME, r.CONTACT_PERSON, LEFT(r.EMAIL, 100), 'SEA',
             CASE WHEN c.FOLLOW_UP_DATE IS NULL THEN 'COMMUNICATION' ELSE 'FOLLOW_UP' END,
             LEFT(N'Rate sheet emailed: ' + c.SHEET_TITLE + ISNULL(N' (valid until ' + c.VALID_TO + N')', N''), 500),
             0, c.FOLLOW_UP_DATE, 0, c.CREATED_BY, GETUTCDATE(), GETUTCDATE()
      FROM [dbo].[TBL_PROMO_RECIPIENTS] r
      JOIN [dbo].[TBL_PROMO_CAMPAIGNS] c ON c.ID = r.CAMPAIGN_ID
      WHERE r.ID = @rid;
      UPDATE [dbo].[TBL_PROMO_RECIPIENTS]
      SET STATUS = 'SENT', SENT_AT = GETUTCDATE(), ACTIVITY_ID = CAST(SCOPE_IDENTITY() AS int) WHERE ID = @rid;
    END
    COMMIT;` : `
    SET XACT_ABORT ON;
    BEGIN TRAN;
    DECLARE @aid int;
    SELECT @aid = ACTIVITY_ID FROM [dbo].[TBL_PROMO_RECIPIENTS] WITH (UPDLOCK, ROWLOCK) WHERE ID = @rid;
    DELETE FROM [dbo].[TBL_CALLS_VISITS] WHERE ID = @aid AND ACTIVITY_TYPE = '${RATE_EMAIL}';
    UPDATE [dbo].[TBL_PROMO_RECIPIENTS] SET STATUS = 'PENDING', SENT_AT = NULL, ACTIVITY_ID = NULL WHERE ID = @rid;
    COMMIT;`)
}
