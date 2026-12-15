"use client"

// Server data for the Freehand Shipment Tracker (TanStack Query).
//
// Keys:
//   ["/api/freehand", { …params, page, limit }]       shipment list pages (usePagedList)
//   ["/api/freehand/tasks", { …params, page, limit }] task list pages (usePagedList)
//   ["/api/freehand", "stats"]                         KPI counts
//   ["/api/freehand", "detail", id]                    one shipment + its checklist
//   ["/api/freehand", "users"]                         responsible-person choices
//
// invalidateFhLists() refreshes lists + stats after any write, but leaves the
// detail cache alone (it is kept current from mutation responses).

import { useRef } from "react"
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { istToday } from "@/lib/constants/freehand"
import type {
  FhChecklistItem,
  FhCreateInput,
  FhItemPatch,
  FhItemPatchResult,
  FhShipment,
  FhShipmentDetail,
  FhStats,
  FhUser,
} from "@/lib/types/freehand"

export const FH_ENDPOINT = "/api/freehand"
export const FH_TASKS_ENDPOINT = "/api/freehand/tasks"
export const FH_PAGE_SIZE = 20

export const fhKeys = {
  stats: [FH_ENDPOINT, "stats"] as const,
  users: [FH_ENDPOINT, "users"] as const,
  detail: (id: string) => [FH_ENDPOINT, "detail", id] as const,
}

/** fetch + JSON; non-2xx throws Error(body.error). Pass `json` to send a JSON body. */
export async function fhFetch<T>(url: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init
  const res = await fetch(
    url,
    json === undefined
      ? rest
      : { ...rest, headers: { "Content-Type": "application/json", ...rest.headers }, body: JSON.stringify(json) },
  )
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`)
  return data as T
}

export const errMsg = (e: unknown, fallback = "Something went wrong") =>
  e instanceof Error && e.message ? e.message : fallback

/** Lists, tasks and stats — not the detail cache or the users list. */
export function invalidateFhLists(qc: QueryClient) {
  return qc.invalidateQueries({
    predicate: (q) => {
      const [root, sub] = q.queryKey as [unknown, unknown]
      if (root === FH_TASKS_ENDPOINT) return true
      return root === FH_ENDPOINT && sub !== "detail" && sub !== "users"
    },
  })
}

// ─── Reads ─────────────────────────────────────────────────────

export function useFhStats() {
  return useQuery({
    queryKey: fhKeys.stats,
    queryFn: ({ signal }) => fhFetch<FhStats>(`${FH_ENDPOINT}/stats`, { signal }),
    staleTime: 30_000,
  })
}

/** Responsible-person choices — rarely change, cached for 10 minutes. */
export function useFhUsers() {
  return useQuery({
    queryKey: fhKeys.users,
    queryFn: ({ signal }) => fhFetch<FhUser[]>(`${FH_ENDPOINT}/users`, { signal }),
    staleTime: 10 * 60_000,
    gcTime: 30 * 60_000,
  })
}

export function useFhShipment(id: string) {
  return useQuery({
    queryKey: fhKeys.detail(id),
    queryFn: ({ signal }) => fhFetch<FhShipmentDetail>(`${FH_ENDPOINT}/${encodeURIComponent(id)}`, { signal }),
    staleTime: 30_000,
    retry: false,
  })
}

// ─── Writes ────────────────────────────────────────────────────

export type FhHeaderPatch = Partial<Omit<FhShipment, "id" | "ref" | "created_by" | "created_by_name" | "created_at" | "updated_at">>

export function useCreateShipment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: FhCreateInput) => fhFetch<{ id: string; ref: string }>(FH_ENDPOINT, { method: "POST", json: body }),
    onSuccess: () => { void invalidateFhLists(qc) },
  })
}

/** Header fields / notes / cancel / reopen. The server returns the full detail, which replaces the cache. */
export function usePatchShipment(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: FhHeaderPatch) =>
      fhFetch<FhShipmentDetail>(`${FH_ENDPOINT}/${encodeURIComponent(id)}`, { method: "PATCH", json: patch }),
    onSuccess: (detail) => { qc.setQueryData(fhKeys.detail(id), detail) },
    onSettled: () => { void invalidateFhLists(qc) },
  })
}

export function useDeleteShipment(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => fhFetch<{ ok: boolean }>(`${FH_ENDPOINT}/${encodeURIComponent(id)}`, { method: "DELETE" }),
    // The detail cache is left to expire: removing it while the page is still mounted
    // would trigger a refetch (404) before the redirect lands.
    onSuccess: () => { void invalidateFhLists(qc) },
  })
}

/** What the server will do with a status change, applied locally so the row updates instantly. */
function applyItemPatch(item: FhChecklistItem, patch: FhItemPatch): FhChecklistItem {
  const next: FhChecklistItem = { ...item, ...patch } as FhChecklistItem
  if (patch.status && !("done_date" in patch)) {
    if (patch.status === "COMPLETED" && !item.done_date) next.done_date = istToday()
    if (patch.status === "PENDING" || patch.status === "IN_PROGRESS") next.done_date = null
  }
  return next
}

interface ItemPatchVars { itemId: string; patch: FhItemPatch }
interface ItemPatchCtx { seq: number; prev: FhChecklistItem | null }

/**
 * Optimistic checklist-item update:
 *  - patches the item in the detail cache immediately
 *  - on success writes the server's item (server fills / clears done_date) + shipment_status
 *  - on error restores the item's previous values
 * Several quick edits on one item may overlap; only the latest response is written
 * back, so an older response never overwrites a newer optimistic value.
 */
export function usePatchItem(shipmentId: string) {
  const qc = useQueryClient()
  const latest = useRef(new Map<string, number>())
  // Edits to one item go to the server one at a time, in the order they were made.
  // Sent in parallel (e.g. tick + remarks blur), the server could apply them out of
  // order and the "latest" response would carry a stale status.
  const queue = useRef(new Map<string, Promise<unknown>>())
  const key = fhKeys.detail(shipmentId)

  const setItem = (itemId: string, fn: (i: FhChecklistItem) => FhChecklistItem, status?: FhShipmentDetail["shipment_status"]) => {
    qc.setQueryData<FhShipmentDetail>(key, (old) =>
      old
        ? {
            ...old,
            ...(status ? { shipment_status: status } : {}),
            items: old.items.map((i) => (i.id === itemId ? fn(i) : i)),
          }
        : old,
    )
  }

  return useMutation<FhItemPatchResult, Error, ItemPatchVars, ItemPatchCtx>({
    mutationFn: ({ itemId, patch }) => {
      const before = queue.current.get(itemId) ?? Promise.resolve()
      const run = before.catch(() => {}).then(() =>
        fhFetch<FhItemPatchResult>(
          `${FH_ENDPOINT}/${encodeURIComponent(shipmentId)}/items/${encodeURIComponent(itemId)}`,
          { method: "PATCH", json: patch },
        ),
      )
      queue.current.set(itemId, run)
      return run
    },
    onMutate: async ({ itemId, patch }) => {
      await qc.cancelQueries({ queryKey: key })
      const seq = (latest.current.get(itemId) ?? 0) + 1
      latest.current.set(itemId, seq)
      const prev = qc.getQueryData<FhShipmentDetail>(key)?.items.find((i) => i.id === itemId) ?? null
      setItem(itemId, (i) => applyItemPatch(i, patch))
      return { seq, prev }
    },
    onSuccess: (res, { itemId }, ctx) => {
      const isLatest = ctx?.seq === latest.current.get(itemId)
      if (isLatest && res?.item) setItem(itemId, () => res.item, res.shipment_status)
      else if (res?.shipment_status) setItem(itemId, (i) => i, res.shipment_status)
    },
    onError: (_err, { itemId, patch }, ctx) => {
      const prev = ctx?.prev
      if (prev && ctx?.seq === latest.current.get(itemId)) {
        // Put back only what this edit touched (plus done_date, which a status change moves).
        setItem(itemId, (i) => {
          const restored = { ...i } as Record<string, unknown>
          const src = prev as unknown as Record<string, unknown>
          for (const k of Object.keys(patch)) restored[k] = src[k]
          if (patch.status) restored.done_date = prev.done_date
          return restored as unknown as FhChecklistItem
        })
      } else {
        void qc.invalidateQueries({ queryKey: key })
      }
    },
    onSettled: () => { void invalidateFhLists(qc) },
  })
}
