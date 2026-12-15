"use client"

import { useParams } from "next/navigation"
import { ShipmentChecklist } from "@/components/freehand/ShipmentChecklist"

/** Freehand shipment checklist — every activity from booking to sailing on one page. */
export default function FreehandShipmentPage() {
  const params = useParams<{ id: string }>()
  const id = Array.isArray(params.id) ? params.id[0] : params.id
  // Remount per shipment so per-row drafts never leak between shipments.
  return <ShipmentChecklist key={id} id={id} />
}
