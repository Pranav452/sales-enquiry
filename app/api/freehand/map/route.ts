import { NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { friendlyDbError, getPool } from "@/lib/mssql/client"
import { fhRef, istToday } from "@/lib/constants/freehand"
import { CHECKLIST_T, SHIPMENTS_T, bindVc, visibility } from "@/lib/mssql/freehand"
import { FH_MAP_ETA_GRACE_DAYS, FH_MAP_LIMIT, type FhMapResponse, type FhMapShipment } from "@/lib/types/freehand-map"

/** 'YYYY-MM-DD' shifted by whole days. */
function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
}

// ─── GET /api/freehand/map ────────────────────────────────────
// Shipments on the water (FhMapResponse): not cancelled, departed (ATD checkpoint date, else ETD)
// on/before today IST and ETA on/after today minus the grace days. One round trip: the rows
// (TOP FH_MAP_LIMIT, only the columns the map needs) + the header counts.
export async function GET() {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  try {
    const today = istToday()
    const pool = await getPool(auth.company)
    const req = pool.request()
    bindVc(req, "today", today)
    bindVc(req, "from", addDays(today, -FH_MAP_ETA_GRACE_DAYS))
    const vis = visibility(req, auth, "s")

    // ATD counts once the checkpoint is completed with a date (the UI completes it when a date is entered).
    const base = `
      FROM ${SHIPMENTS_T} s
      LEFT JOIN ${CHECKLIST_T} a
        ON a.SHIPMENT_ID = s.ID AND a.ITEM_KEY = 'ATD' AND a.STATUS = 'COMPLETED' AND a.DONE_DATE IS NOT NULL
      WHERE s.SHIPMENT_STATUS <> 'CANCELLED'${vis ? ` AND ${vis}` : ""}`
    const dep = "ISNULL(a.DONE_DATE, s.ETD)"
    const onWater = `${dep} <= @today AND LEN(${dep}) = 10 AND s.ETA >= @from AND LEN(s.ETA) = 10`

    const result = await req.query(`
      SET NOCOUNT ON;
      SELECT TOP ${FH_MAP_LIMIT}
        CAST(s.ID AS varchar(20)) AS id,
        s.SHIPMENT_STATUS AS shipment_status,
        s.BOOKING_NO      AS booking_no,
        s.SHIPPER         AS shipper,
        s.CONSIGNEE       AS consignee,
        s.SHIPPING_LINE   AS shipping_line,
        s.VESSEL          AS vessel,
        s.VOYAGE          AS voyage,
        s.CONTAINER_TYPE  AS container_type,
        s.CONTAINER_QTY   AS container_qty,
        s.POL             AS pol,
        s.POD             AS pod,
        s.ETD             AS etd,
        s.ETA             AS eta,
        a.DONE_DATE       AS atd
      ${base} AND ${onWater}
      ORDER BY s.ETA ASC, s.ID ASC;

      SELECT
        SUM(CASE WHEN ${onWater} THEN 1 ELSE 0 END) AS in_transit,
        SUM(CASE WHEN s.SHIPMENT_STATUS = 'ONGOING' AND (${dep} IS NULL OR ${dep} > @today) THEN 1 ELSE 0 END) AS not_sailed
      ${base};`)

    const sets = result.recordsets as unknown as Record<string, unknown>[][]
    const shipments: FhMapShipment[] = (sets[0] ?? []).map((r) => {
      const atd = (r.atd as string | null) ?? null
      return {
        id: String(r.id),
        ref: fhRef(String(r.id)),
        shipment_status: r.shipment_status as FhMapShipment["shipment_status"],
        booking_no: String(r.booking_no ?? ""),
        shipper: (r.shipper as string | null) ?? null,
        consignee: (r.consignee as string | null) ?? null,
        shipping_line: (r.shipping_line as string | null) ?? null,
        vessel: (r.vessel as string | null) ?? null,
        voyage: (r.voyage as string | null) ?? null,
        container_type: (r.container_type as string | null) ?? null,
        container_qty: r.container_qty == null ? null : Number(r.container_qty),
        pol: (r.pol as string | null) ?? null,
        pod: (r.pod as string | null) ?? null,
        departure: (atd ?? (r.etd as string)) as string,
        departure_actual: !!atd,
        etd: (r.etd as string | null) ?? null,
        eta: r.eta as string,
      }
    })
    const counts = sets[1]?.[0] ?? {}

    const body: FhMapResponse = {
      shipments,
      in_transit: Number(counts.in_transit ?? 0),
      not_sailed: Number(counts.not_sailed ?? 0),
      today,
    }
    return NextResponse.json(body)
  } catch (err) {
    return NextResponse.json({ error: friendlyDbError(err) }, { status: 500 })
  }
}
