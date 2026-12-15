// Freehand Shipment Tracking — live map contract (GET /api/freehand/map).
// Kept apart from lib/types/freehand.ts so the map can evolve on its own.

import type { FhShipmentStatus } from "@/lib/constants/freehand"

/** A shipment that is on the water: departed (ATD, else ETD) on/before today and ETA no more than 3 days ago. */
export interface FhMapShipment {
  id: string
  /** fhRef(id) → 'FH-00042'. */
  ref: string
  shipment_status: FhShipmentStatus
  booking_no: string
  shipper: string | null
  consignee: string | null
  shipping_line: string | null
  vessel: string | null
  voyage: string | null
  container_type: string | null
  container_qty: number | null
  pol: string | null
  pod: string | null
  /** YYYY-MM-DD — the ATD checkpoint's date when recorded, otherwise the ETD. */
  departure: string
  /** true = departure is the recorded ATD; false = estimated from the ETD. */
  departure_actual: boolean
  etd: string | null
  /** YYYY-MM-DD */
  eta: string
}

export interface FhMapResponse {
  /** Sorted by ETA (soonest first). At most FH_MAP_LIMIT rows. */
  shipments: FhMapShipment[]
  /** Every visible shipment on the water (can exceed shipments.length when capped). */
  in_transit: number
  /** ONGOING shipments that have not sailed yet (no departure date, or one after today). */
  not_sailed: number
  /** IST date the window was computed for (YYYY-MM-DD). */
  today: string
}

/** Most shipments the map draws at once. */
export const FH_MAP_LIMIT = 300
/** A shipment stays on the map this many days past its ETA (arrival not yet confirmed). */
export const FH_MAP_ETA_GRACE_DAYS = 3
