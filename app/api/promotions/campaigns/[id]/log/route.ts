import { NextRequest, NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { getPool, sql } from "@/lib/mssql/client"
import { ownerWhere, parseId, promoError, setRecipientSent } from "@/lib/mssql/promotions"

/** Records that an email was opened for sending in the user's mail app, or undoes that. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const id = parseId((await params).id)
  const b = (await req.json().catch(() => ({}))) as { recipient_id?: number; sent?: boolean }
  const rid = parseId(String(b.recipient_id ?? ""))
  if (!id || !rid || typeof b.sent !== "boolean") return NextResponse.json({ error: "Invalid request" }, { status: 400 })
  try {
    const pool = await getPool(auth.company)
    const r = pool.request().input("id", sql.Int, id).input("rid", sql.Int, rid)
    const own = await r.query(`
      SELECT r.ID FROM [dbo].[TBL_PROMO_RECIPIENTS] r
      JOIN [dbo].[TBL_PROMO_CAMPAIGNS] c ON c.ID = r.CAMPAIGN_ID
      WHERE r.ID = @rid AND c.ID = @id AND ${ownerWhere(r, auth, "c")}`)
    if (!own.recordset.length) return NextResponse.json({ error: "Recipient not found" }, { status: 404 })
    await setRecipientSent(pool, rid, b.sent)
    return NextResponse.json({ ok: true })
  } catch (err) {
    const e = promoError(err)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
}
