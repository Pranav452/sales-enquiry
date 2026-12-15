// Freehand Shipment Tracking — API response shapes (snake_case, as the API returns them).
// Contract between app/api/freehand/** and the UI. See lib/constants/freehand.ts for helpers.

import type { FhItemStatus, FhShipmentStatus } from "@/lib/constants/freehand"

/** TBL_FH_SHIPMENTS row. */
export interface FhShipment {
  id: string
  /** Display ref, fhRef(id) → 'FH-00042'. */
  ref: string
  shipment_status: FhShipmentStatus
  enq_id: string | null
  enq_ref_no: string | null
  job_no: string | null
  shipper: string | null
  consignee: string | null
  sales_person: string | null
  branch: string | null
  shipping_line: string | null
  booking_no: string
  vessel: string | null
  voyage: string | null
  etd: string | null            // YYYY-MM-DD
  eta: string | null            // YYYY-MM-DD
  pol: string | null
  pod: string | null
  container_type: string | null
  container_qty: number | null
  container_nos: string | null
  stuffing_location: string | null
  sb_no: string | null
  gate_in_at: string | null     // PORT | CFS
  notes: string | null
  created_by: string | null
  created_by_name: string | null
  created_at: string | null     // YYYY-MM-DD
  updated_at: string | null     // YYYY-MM-DD HH:mm (server time)
}

/** List row: shipment + checklist progress. */
export interface FhShipmentSummary extends FhShipment {
  items_total: number
  /** COMPLETED + NA */
  items_done: number
  /** Open items whose DUE_AT has passed. */
  items_overdue: number
  /** Earliest DUE_AT among open items, or null. */
  next_due_at: string | null
  /** ITEM_KEY of that earliest open deadline. */
  next_due_key: string | null
}

/** TBL_FH_CHECKLIST row. */
export interface FhChecklistItem {
  id: string
  shipment_id: string
  item_key: string
  sort_order: number
  status: FhItemStatus
  done_date: string | null      // YYYY-MM-DD
  due_at: string | null         // YYYY-MM-DD HH:mm IST
  assigned_to_id: string | null
  assigned_to_name: string | null
  remarks: string | null
  updated_at: string | null
}

/** GET /api/freehand/[id] */
export interface FhShipmentDetail extends FhShipment {
  items: FhChecklistItem[]
}

/** Open checklist item joined with its shipment — tasks list + reminders. */
export interface FhTask extends FhChecklistItem {
  ref: string
  booking_no: string
  shipper: string | null
  shipping_line: string | null
  vessel: string | null
  voyage: string | null
  etd: string | null
  pol: string | null
  pod: string | null
  shipment_status: FhShipmentStatus
}

/** GET /api/freehand/stats — counts across shipments the user can see. */
export interface FhStats {
  ongoing: number
  completed: number
  cancelled: number
  /** Open items on ONGOING shipments whose deadline has passed. */
  overdue_tasks: number
  /** Open items on ONGOING shipments due within FH_DUE_SOON_HOURS. */
  due_soon_tasks: number
  /** All open items on ONGOING shipments. */
  open_tasks: number
  /** Open items on ONGOING shipments assigned to the current user. */
  my_open_tasks: number
}

/** GET /api/freehand/users — people who can be made responsible for an activity. */
export interface FhUser {
  id: string
  name: string
  email: string | null
}

/** PATCH /api/freehand/[id]/items/[itemId] body. All optional; null clears. */
export interface FhItemPatch {
  status?: FhItemStatus
  done_date?: string | null
  due_at?: string | null
  assigned_to_id?: string | null
  assigned_to_name?: string | null
  remarks?: string | null
}

/** PATCH /api/freehand/[id]/items/[itemId] response. */
export interface FhItemPatchResult {
  item: FhChecklistItem
  /** Shipment status after the server recalculated it (all items closed → COMPLETED). */
  shipment_status: FhShipmentStatus
}

/** POST /api/freehand body. */
export interface FhCreateInput {
  booking_no: string
  enq_id?: string | null
  enq_ref_no?: string | null
  job_no?: string | null
  shipper?: string | null
  consignee?: string | null
  sales_person?: string | null
  branch?: string | null
  shipping_line?: string | null
  vessel?: string | null
  voyage?: string | null
  etd?: string | null
  eta?: string | null
  pol?: string | null
  pod?: string | null
  container_type?: string | null
  container_qty?: number | null
  notes?: string | null
  /** YYYY-MM-DD — marks BOOKING_CONFIRMED completed on that date. */
  booking_conf_date?: string | null
  /** 'YYYY-MM-DD HH:mm' IST — DUE_AT of SI_SUBMISSION / VGM_SUBMISSION / GATE_IN. */
  si_cutoff?: string | null
  vgm_cutoff?: string | null
  gate_cutoff?: string | null
  /** Default responsible person for every checkpoint. */
  assign_all_to_id?: string | null
  assign_all_to_name?: string | null
}
