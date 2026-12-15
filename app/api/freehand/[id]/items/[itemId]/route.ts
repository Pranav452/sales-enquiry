import { NextRequest, NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { friendlyDbError, getPool } from "@/lib/mssql/client"
import { mapItem, parseId, prepareItemPatch } from "@/lib/mssql/freehand"
import { istToday, type FhShipmentStatus } from "@/lib/constants/freehand"
import type { FhItemPatchResult } from "@/lib/types/freehand"

// ─── PATCH /api/freehand/[id]/items/[itemId] ──────────────────
// body: FhItemPatch → FhItemPatchResult
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; itemId: string }> },
) {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const p = await params
  const shipmentId = parseId(p.id)
  const itemId = parseId(p.itemId)
  if (!shipmentId || !itemId) return NextResponse.json({ error: "Not found" }, { status: 404 })

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  try {
    const pool = await getPool(auth.company)
    const req = pool.request()
    const prepared = prepareItemPatch(req, auth, shipmentId, itemId, body, istToday())
    if ("error" in prepared) return NextResponse.json({ error: prepared.error }, { status: 400 })

    const result = await req.query(prepared.sql)
    const [items, ship] = result.recordsets as unknown as Record<string, unknown>[][]
    if (!items?.length) return NextResponse.json({ error: "Not found" }, { status: 404 })

    const out: FhItemPatchResult = {
      item: mapItem(items[0]),
      shipment_status: (ship[0]?.shipment_status as FhShipmentStatus) ?? "ONGOING",
    }
    return NextResponse.json(out)
  } catch (err) {
    return NextResponse.json({ error: friendlyDbError(err) }, { status: 500 })
  }
}
