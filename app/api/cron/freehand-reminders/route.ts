import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { getPool } from "@/lib/mssql/client"
import { transporter } from "@/lib/email/mailer"
import { getAuthContext } from "@/lib/api-auth"
import { sendPushToUsers } from "@/lib/webpush/vapid"
import {
  FH_DUE_SOON_HOURS, FH_ITEM_MAP, dueRelativeLabel, fhRef, formatDueAt, istNow,
} from "@/lib/constants/freehand"
import { CHECKLIST_T, SHIPMENTS_T, bindVc, openItem } from "@/lib/mssql/freehand"

const APP_URL = "https://sales-enquiry-two.vercel.app/freehand"

interface DueRow {
  item_key: string
  due_at: string
  assigned_to_id: string | null
  shipment_id: string
  booking_no: string
  shipper: string | null
  vessel: string | null
  voyage: string | null
  created_by: string | null
  db: "Manilal" | "Links"
}

interface Profile { id: string; email: string | null; role: string | null; full_name: string | null }

function supabaseAdmin() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
}

async function getProfiles(): Promise<Profile[]> {
  try {
    const { data, error } = await supabaseAdmin().from("user_profiles").select("id, email, role, full_name")
    if (error || !data) return []
    return data as Profile[]
  } catch {
    return []
  }
}

async function getDueItems(company: "manilal" | "links", label: "Manilal" | "Links", soon: string, now: string): Promise<DueRow[]> {
  try {
    const pool = await getPool(company)
    const req = pool.request()
    bindVc(req, "soon", soon)
    const result = await req.query(`
      SELECT c.ITEM_KEY AS item_key, c.DUE_AT AS due_at, c.ASSIGNED_TO_ID AS assigned_to_id,
             CAST(s.ID AS varchar(20)) AS shipment_id, s.BOOKING_NO AS booking_no, s.SHIPPER AS shipper,
             s.VESSEL AS vessel, s.VOYAGE AS voyage, s.CREATED_BY AS created_by
      FROM ${CHECKLIST_T} c
      INNER JOIN ${SHIPMENTS_T} s ON s.ID = c.SHIPMENT_ID
      WHERE ${openItem("c")} AND s.SHIPMENT_STATUS = 'ONGOING'
        AND c.DUE_AT IS NOT NULL AND c.DUE_AT <= @soon
      ORDER BY c.DUE_AT ASC, s.ID DESC, c.SORT_ORDER ASC`)
    void now
    return result.recordset.map((r) => ({ ...r, db: label }))
  } catch (err) {
    console.error(`[cron/freehand-reminders] ${label} query failed:`, err)
    return []
  }
}

// ─── Email ────────────────────────────────────────────────────
const esc = (v: string | null | undefined) =>
  (v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

const TH = "padding:8px 12px;text-align:left;font-size:11px;font-weight:600;color:#64748b;text-transform:uppercase;letter-spacing:.05em;"

function rowHtml(r: DueRow, now: string, who?: string): string {
  const overdue = r.due_at < now
  const color = overdue ? "#dc2626" : "#b45309"
  const vessel = [r.vessel, r.voyage].filter(Boolean).join(" / ")
  return `
    <tr style="border-bottom:1px solid #e2e8f0;">
      ${who !== undefined ? `<td style="padding:10px 12px;font-size:12px;color:#334155;">${esc(who)}</td>` : ""}
      <td style="padding:10px 12px;font-size:13px;font-weight:600;color:#0f172a;">${esc(FH_ITEM_MAP[r.item_key]?.label ?? r.item_key)}</td>
      <td style="padding:10px 12px;font-size:12px;color:#334155;">${esc(r.booking_no)}<br/><span style="color:#64748b;">${esc(fhRef(r.shipment_id))} - ${esc(r.db)}</span></td>
      <td style="padding:10px 12px;font-size:12px;color:#334155;">${esc(r.shipper) || "-"}</td>
      <td style="padding:10px 12px;font-size:12px;color:#334155;">${esc(vessel) || "-"}</td>
      <td style="padding:10px 12px;font-size:12px;">
        ${esc(formatDueAt(r.due_at))}<br/>
        <span style="color:${color};font-weight:600;">${dueRelativeLabel(r.due_at, now)}</span>
      </td>
    </tr>`
}

function tableHtml(rows: DueRow[], now: string, withWho?: (r: DueRow) => string): string {
  return `
    <table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;">
      <thead><tr style="background:#f8fafc;">
        ${withWho ? `<th style="${TH}">Responsible</th>` : ""}
        <th style="${TH}">Activity</th><th style="${TH}">Booking</th><th style="${TH}">Shipper</th>
        <th style="${TH}">Vessel / Voy</th><th style="${TH}">Deadline</th>
      </tr></thead>
      <tbody>${rows.map((r) => rowHtml(r, now, withWho ? withWho(r) : undefined)).join("")}</tbody>
    </table>`
}

function emailHtml(title: string, intro: string, rows: DueRow[], now: string, withWho?: (r: DueRow) => string): string {
  const overdue = rows.filter((r) => r.due_at < now).length
  const stat = (n: number, label: string, color: string) =>
    `<td style="padding:0 28px 0 0;"><div style="font-size:22px;font-weight:700;color:${color};">${n}</div><div style="font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:.05em;">${label}</div></td>`
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/></head>
  <body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;">
  <div style="max-width:760px;margin:24px auto;background:#ffffff;border:1px solid #e2e8f0;">
    <div style="padding:24px 32px;border-bottom:3px solid #2563eb;">
      <h1 style="margin:0;font-size:18px;font-weight:700;color:#0f172a;">${esc(title)}</h1>
      <p style="margin:6px 0 0;font-size:13px;color:#475569;">${esc(intro)}</p>
    </div>
    <div style="padding:16px 32px;border-bottom:1px solid #e2e8f0;">
      <table role="presentation" style="border-collapse:collapse;"><tr>
        ${stat(rows.length, "Total", "#0f172a")}${stat(overdue, "Overdue", "#dc2626")}${stat(rows.length - overdue, `Due within ${FH_DUE_SOON_HOURS}h`, "#b45309")}
      </tr></table>
    </div>
    <div style="padding:24px 32px;">${tableHtml(rows, now, withWho)}</div>
    <div style="padding:16px 32px;border-top:1px solid #e2e8f0;">
      <a href="${APP_URL}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;padding:9px 18px;font-size:13px;font-weight:600;border-radius:4px;">Open Freehand tracker</a>
    </div>
    <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:14px 32px;font-size:11px;color:#94a3b8;text-align:center;">
      Sales Bridge CRM - Automated Freehand cut-off reminder - 8:30 AM IST
    </div>
  </div></body></html>`
}

// ─── GET /api/cron/freehand-reminders ─────────────────────────
export async function GET(req: NextRequest) {
  // This path skips the session check in the proxy, so the secret is mandatory.
  const authHeader = req.headers.get("authorization")
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const now = istNow()
  const soon = istNow(FH_DUE_SOON_HOURS)

  const [profiles, manilal, links] = await Promise.all([
    getProfiles(),
    getDueItems("manilal", "Manilal", soon, now),
    getDueItems("links", "Links", soon, now),
  ])
  const all = [...manilal, ...links].sort((a, b) => a.due_at.localeCompare(b.due_at))
  if (all.length === 0) return NextResponse.json({ sent: false, reason: "No cut-offs due", count: 0 })

  const byId = new Map(profiles.map((p) => [p.id, p]))
  const nameOf = (id: string | null) => {
    const p = id ? byId.get(id) : undefined
    return p?.full_name?.trim() || p?.email || "Unassigned"
  }
  const admins = profiles.filter((p) => p.role === "admin" && p.email)
  const adminIds = new Set(admins.map((a) => a.id))

  // Recipient per item: assignee, else the shipment creator
  const groups = new Map<string, DueRow[]>()
  for (const r of all) {
    const rid = r.assigned_to_id || r.created_by
    if (!rid || adminIds.has(rid)) continue
    const p = byId.get(rid)
    if (!p?.email) continue
    if (!groups.has(rid)) groups.set(rid, [])
    groups.get(rid)!.push(r)
  }

  const results: { email: string; type: string; count: number; ok: boolean }[] = []
  const from = `"Sales Bridge CRM" <${process.env.GMAIL_USER}>`
  const countLabel = (rows: DueRow[]) => {
    const o = rows.filter((r) => r.due_at < now).length
    return `${o} overdue, ${rows.length - o} due soon`
  }

  await Promise.all([...groups.entries()].map(async ([uid, rows]) => {
    const p = byId.get(uid)!
    try {
      await transporter.sendMail({
        from, to: p.email!,
        subject: `Freehand cut-offs: ${countLabel(rows)}`,
        html: emailHtml("Freehand shipment cut-offs", `${nameOf(uid)}, these activities need attention.`, rows, now),
      })
      results.push({ email: p.email!, type: "personal", count: rows.length, ok: true })
    } catch (err) {
      results.push({ email: p.email!, type: "personal", count: rows.length, ok: false })
      console.error(`[cron/freehand-reminders] send failed to ${p.email}:`, err)
    }
  }))

  await Promise.all(admins.map(async (a) => {
    try {
      await transporter.sendMail({
        from, to: a.email!,
        subject: `Freehand digest: ${countLabel(all)}`,
        html: emailHtml("Freehand cut-off digest", "All open cut-offs that are overdue or due soon.", all, now, (r) => nameOf(r.assigned_to_id || r.created_by)),
      })
      results.push({ email: a.email!, type: "admin-digest", count: all.length, ok: true })
    } catch (err) {
      results.push({ email: a.email!, type: "admin-digest", count: all.length, ok: false })
      console.error(`[cron/freehand-reminders] digest failed to ${a.email}:`, err)
    }
  }))

  try {
    await Promise.all([
      ...[...groups.entries()].map(([uid, rows]) =>
        sendPushToUsers([uid], {
          title: `Freehand: ${rows.length} cut-off${rows.length !== 1 ? "s" : ""} need attention`,
          body: countLabel(rows), url: "/freehand", tag: "freehand-reminders",
        })),
      sendPushToUsers([...adminIds], {
        title: `Freehand: ${all.length} cut-off${all.length !== 1 ? "s" : ""} need attention`,
        body: countLabel(all), url: "/freehand", tag: "freehand-reminders-admin",
      }),
    ])
  } catch (err) {
    console.error("[cron/freehand-reminders] push failed:", err)
  }

  return NextResponse.json({ sent: true, now, total: all.length, recipients: groups.size, admins: admins.length, emails: results })
}

// ─── POST — admin manual trigger ──────────────────────────────
export async function POST() {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (auth.role !== "admin") return NextResponse.json({ error: "Admin only" }, { status: 403 })

  const synthetic = new NextRequest("http://localhost/api/cron/freehand-reminders", {
    headers: process.env.CRON_SECRET ? { authorization: `Bearer ${process.env.CRON_SECRET}` } : {},
  })
  return GET(synthetic)
}
