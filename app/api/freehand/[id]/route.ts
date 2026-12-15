import { NextRequest, NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { friendlyDbError, getPool, sql } from "@/lib/mssql/client"
import {
  SHIPMENTS_T, detailSelects, mapItem, mapShipment, parseId, prepareHeaderPatch, visibility,
} from "@/lib/mssql/freehand"
import type { FhShipmentDetail } from "@/lib/types/freehand"

type Ctx = { params: Promise<{ id: string }> }

function toDetail(recordsets: unknown): FhShipmentDetail | null {
  const [head, items] = recordsets as Record<string, unknown>[][]
  if (!head?.length) return null
  return { ...mapShipment(head[0]), items: (items ?? []).map(mapItem) }
}

// ─── GET /api/freehand/[id] ───────────────────────────────────
export async function GET(_request: NextRequest, { params }: Ctx) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: "Not found" }, { status: 404 })

  try {
    const pool = await getPool(auth.company)
    const req = pool.request()
    req.input("id", sql.Int, id)
    const vis = visibility(req, auth, "s")
    const result = await req.query(detailSelects(vis))
    const detail = toDetail(result.recordsets)
    if (!detail) return NextResponse.json({ error: "Not found" }, { status: 404 })
    return NextResponse.json(detail)
  } catch (err) {
    return NextResponse.json({ error: friendlyDbError(err) }, { status: 500 })
  }
}

// ─── PATCH /api/freehand/[id] ─────────────────────────────────
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: "Not found" }, { status: 404 })

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  try {
    const pool = await getPool(auth.company)
    const req = pool.request()
    const prepared = prepareHeaderPatch(req, auth, id, body)
    if ("error" in prepared) return NextResponse.json({ error: prepared.error }, { status: 400 })

    const result = await req.query(prepared.sql)
    const detail = toDetail(result.recordsets)
    if (!detail) return NextResponse.json({ error: "Not found" }, { status: 404 })
    return NextResponse.json(detail)
  } catch (err) {
    return NextResponse.json({ error: friendlyDbError(err) }, { status: 500 })
  }
}

// ─── DELETE /api/freehand/[id] ────────────────────────────────
// Admin or creator only; checklist rows cascade.
export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: "Not found" }, { status: 404 })

  try {
    const pool = await getPool(auth.company)
    const req = pool.request()
    req.input("id", sql.Int, id)
    const admin = auth.role === "admin"
    if (!admin) req.input("uid", sql.VarChar, auth.userId)
    const result = await req.query(`
      SET NOCOUNT ON;
      DECLARE @n int;
      DELETE FROM ${SHIPMENTS_T} WHERE ID = @id${admin ? "" : " AND CREATED_BY = @uid"};
      SET @n = @@ROWCOUNT;
      SELECT @n AS deleted, (SELECT COUNT(*) FROM ${SHIPMENTS_T} WHERE ID = @id) AS remaining;`)
    const { deleted, remaining } = result.recordset[0] as { deleted: number; remaining: number }
    if (deleted > 0) return NextResponse.json({ ok: true })
    if (remaining > 0) return NextResponse.json({ error: "Only an admin or the creator can delete this shipment" }, { status: 403 })
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  } catch (err) {
    return NextResponse.json({ error: friendlyDbError(err) }, { status: 500 })
  }
}
