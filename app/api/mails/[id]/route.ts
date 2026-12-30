import { NextRequest, NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { getPool, sql } from "@/lib/mssql/client"
import { apiDbError, ownerWhere, parseId } from "@/lib/mssql/owned"

/** Removes a log entry, for a mail that was opened but never sent. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 })
  try {
    const r = (await getPool(auth.company)).request().input("id", sql.Int, id)
    const res = await r.query(`DELETE m FROM [dbo].[TBL_MAILS] m WHERE m.ID = @id AND ${ownerWhere(r, auth, "m")}`)
    if (!res.rowsAffected[0]) return NextResponse.json({ error: "Mail not found" }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    const e = apiDbError(err)
    return NextResponse.json({ error: e.error }, { status: e.status })
  }
}
