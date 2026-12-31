// Customer rate sheet PDF. Takes a CustomerSheet only, so buy rates and margins
// can never reach it. jsPDF is loaded on demand.
import type { jsPDF } from "jspdf"
import { fmtDate, type CustomerSheet } from "@/lib/rate-pdf"

type RGB = [number, number, number]
const NAVY: RGB = [6, 24, 38]
const ROW_A: RGB = [16, 40, 66]
const ROW_B: RGB = [22, 49, 71]
const GOLD: RGB = [214, 168, 65]
const WHITE: RGB = [255, 255, 255]
const MUTED: RGB = [170, 184, 198]

const W = 210, H = 297, M = 11
const ROW_H = 7.6, GAP = 0.7, HEAD_H = 8

export interface PdfLogo { data: string; format: "JPEG" | "PNG"; w: number; h: number }

/** Built-in PDF fonts are Latin-1 only; anything else would print as garbage. */
function latin(s: string): string {
  return s.replace(/₹/g, "INR ").replace(/[\u2013\u2014]/g, "-").replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"').replace(/\u2022/g, "-").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\xff]/g, "?")
}

/** Draws text on one line, shrinking (then cutting) it to fit maxW. */
function fit(doc: jsPDF, text: string, x: number, y: number, maxW: number, size: number, align: "left" | "center" = "left") {
  let t = latin(text), s = size
  doc.setFontSize(s)
  while (s > 5.5 && doc.getTextWidth(t) > maxW) { s -= 0.25; doc.setFontSize(s) }
  if (doc.getTextWidth(t) > maxW) {
    while (t.length > 1 && doc.getTextWidth(t + "...") > maxW) t = t.slice(0, -1)
    t += "..."
  }
  doc.text(t, x, y, { align, baseline: "middle" })
}

/** Wraps comma-separated charges without splitting a charge across lines where possible. */
function wrapCharges(doc: jsPDF, text: string, maxW: number): string[] {
  const lines: string[] = []
  let line = ""
  for (const part of latin(text).split(/,\s+/).filter(Boolean)) {
    const next = line ? `${line}, ${part}` : part
    if (doc.getTextWidth(next + ",") <= maxW) { line = next; continue }
    if (line) lines.push(line + ",")
    const pieces = doc.splitTextToSize(part, maxW) as string[]
    lines.push(...pieces.slice(0, -1))
    line = pieces[pieces.length - 1]
  }
  if (line) lines.push(line)
  return lines
}

export async function buildRateSheetPdf(s: CustomerSheet, company: string, logo: PdfLogo | null): Promise<jsPDF> {
  const { jsPDF } = await import("jspdf")
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true })
  const links = company === "links"
  const name = links ? "LINKS CARGO" : "MANILAL PATEL"
  const fill = (c: RGB) => doc.setFillColor(...c)
  const ink = (c: RGB) => doc.setTextColor(...c)
  const rule = (y: number) => { doc.setDrawColor(...GOLD); doc.setLineWidth(0.4); doc.line(M + 6, y, W - M - 6, y) }

  const background = () => {
    fill(NAVY); doc.rect(0, 0, W, H, "F")
    fill(GOLD); doc.rect(0, 0, W, 2.2, "F")
    doc.setDrawColor(70, 98, 124); doc.setLineWidth(0.3); doc.rect(4.5, 5, W - 9, H - 10)
  }

  background()
  let y = 9
  if (logo) {
    const k = Math.min(60 / logo.w, (links ? 28 : 38) / logo.h)
    const w = logo.w * k, h = logo.h * k
    // Both logos have dark lettering on white, so they sit on a white panel.
    fill(WHITE); doc.roundedRect((W - w) / 2 - 3, y, w + 6, h + 4, 1.5, 1.5, "F")
    doc.addImage(logo.data, logo.format, (W - w) / 2, y + 2, w, h)
    y += h + 12
  } else y += 8
  ink(WHITE); doc.setFont("times", "bold")
  fit(doc, s.title.toUpperCase(), W / 2, y, W - 40, 27, "center")
  y += 9
  ink(GOLD); doc.setFont("helvetica", "bold")
  if (s.subtitle) { fit(doc, s.subtitle, W / 2, y, W - 40, 11.5, "center"); y += 6.5 }
  const validity = `${s.valid_from ? `Valid ${fmtDate(s.valid_from)} to` : "Valid until"} ${fmtDate(s.valid_to)}`
  ink(WHITE)
  fit(doc, `${validity}   |   Rates in ${s.currency} per container`, W / 2, y, W - 40, 9, "center")
  y += 5; rule(y); y += 4

  // ── Table: two side-by-side blocks, or one wide block with extra columns ──
  const wide = s.show_line || s.show_transit || s.show_origin || s.show_charges
  const blocks = wide || s.rows.length <= 12 ? 1 : 2
  const gutter = 6
  const bw = (W - 2 * M - gutter * (blocks - 1)) / blocks
  const rateW = blocks === 2 ? 15.5 : s.show_charges ? 17 : 22
  const extras = [
    ...(s.show_origin ? [{ label: "FROM", key: "origin" as const, w: s.show_charges ? 26 : 32 }] : []),
    ...(s.show_line ? [{ label: "CARRIER", key: "line" as const, w: s.show_charges ? 20 : 34 }] : []),
    ...(s.show_transit ? [{ label: "TRANSIT", key: "transit" as const, w: s.show_charges ? 17 : 24 }] : []),
  ]
  const free = bw - rateW * 3 - extras.reduce((n, e) => n + e.w, 0)
  const portW = s.show_charges ? Math.min(46, free * 0.5) : free
  const chargeW = free - portW
  const LINE_H = 3.1
  doc.setFont("helvetica", "normal"); doc.setFontSize(7.5)
  const charges = s.rows.map((r) => (s.show_charges ? wrapCharges(doc, r.charges || "-", chargeW - 5) : []))
  const heights = charges.map((c) => Math.max(ROW_H, c.length * LINE_H + 2.6))

  const header = (x: number, top: number) => {
    fill(GOLD); doc.roundedRect(x, top, bw, HEAD_H, 1.2, 1.2, "F")
    ink(NAVY); doc.setFont("helvetica", "bold")
    const mid = top + HEAD_H / 2
    fit(doc, "DESTINATION", x + 2.5, mid, portW - 4, 8)
    let cx = x + portW
    for (const e of extras) { fit(doc, e.label, cx + e.w / 2, mid, e.w - 2, 8, "center"); cx += e.w }
    for (const l of ["20'GP", "40'GP", "40'HC"]) { fit(doc, l, cx + rateW / 2, mid, rateW - 1, 8, "center"); cx += rateW }
    if (s.show_charges) fit(doc, "ADDITIONAL CHARGES", cx + 2.5, mid, chargeW - 4, 8)
  }
  const row = (n: number, i: number, x: number, top: number) => {
    const r = s.rows[n], h = heights[n]
    fill(i % 2 ? ROW_B : ROW_A); doc.roundedRect(x, top, bw, h, 0.9, 0.9, "F")
    ink(WHITE); doc.setFont("helvetica", "bold")
    const mid = top + h / 2
    fit(doc, r.port, x + 2.5, mid, portW - 4, 8.5)
    let cx = x + portW
    for (const e of extras) { fit(doc, r[e.key] || "-", cx + e.w / 2, mid, e.w - 2, 8, "center"); cx += e.w }
    for (const v of r.rates) { fit(doc, v, cx + rateW / 2, mid, rateW - 1, 8.5, "center"); cx += rateW }
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5)
    charges[n].forEach((t, k) => doc.text(t, cx + 2.5, mid + (k - (charges[n].length - 1) / 2) * LINE_H, { baseline: "middle" }))
  }

  const BOTTOM = H - 30          // room for the footer
  let at = 0
  while (at < s.rows.length) {
    // Rows can differ in height only in the single-block layout.
    const room = BOTTOM - y - HEAD_H - GAP
    let perBlock = 0
    for (let used = 0; at + perBlock < s.rows.length; perBlock++) {
      used += heights[at + perBlock] + GAP
      if (used > room) break
    }
    perBlock = Math.max(1, perBlock)
    const left = s.rows.length - at
    const take = Math.min(left, perBlock * blocks)
    const inFirst = Math.ceil(take / blocks)
    for (let b = 0; b < blocks; b++) {
      const from = at + b * inFirst, to = Math.min(at + take, from + inFirst)
      if (from >= to) continue
      const x = M + b * (bw + gutter)
      header(x, y)
      let top = y + HEAD_H + GAP
      for (let n = from; n < to; n++) { row(n, n - from, x, top); top += heights[n] + GAP }
    }
    y += HEAD_H + GAP + heights.slice(at, at + inFirst).reduce((a, h) => a + h + GAP, 0) + 4
    at += take
    if (at < s.rows.length) { doc.addPage(); background(); y = 14 }
  }

  // ── Charges and terms ──
  for (const [heading, lines] of [["CHARGES FOR ALL DESTINATIONS", s.charges], ["TERMS & CONDITIONS", s.terms]] as const) {
    if (!lines.length) continue
    doc.setFont("helvetica", "normal"); doc.setFontSize(8)
    const wrapped = lines.flatMap((l) => (doc.splitTextToSize(latin(l), W - 2 * M - 8) as string[])
      .map((t, i) => ({ t, first: i === 0 })))
    if (y + 5 + Math.min(wrapped.length, 3) * 3.9 > BOTTOM) { doc.addPage(); background(); y = 16 }
    ink(GOLD); doc.setFont("helvetica", "bold"); doc.setFontSize(9)
    doc.text(heading, M + 2, y + 2); y += 6.5
    for (const { t, first } of wrapped) {
      if (y > BOTTOM) { doc.addPage(); background(); y = 16 }
      ink(WHITE); doc.setFont("helvetica", "normal"); doc.setFontSize(8)
      if (first) { fill(GOLD); doc.circle(M + 3, y - 1, 0.5, "F") }
      doc.text(t, M + 6, y); y += 3.9
    }
    y += 3
  }

  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    rule(H - 24)
    ink(WHITE); doc.setFont("times", "bold"); doc.setFontSize(15)
    doc.text(name, W / 2, H - 17, { align: "center" })
    if (!links) {
      ink(GOLD); doc.setFont("helvetica", "bold"); doc.setFontSize(8)
      doc.text("75 YEARS OF LEGACY", W / 2, H - 12, { align: "center" })
    }
    if (pages > 1) {
      ink(MUTED); doc.setFont("helvetica", "normal"); doc.setFontSize(7)
      doc.text(`Page ${p} of ${pages}`, W - M - 2, H - 8, { align: "right" })
    }
  }
  return doc
}

const logos = new Map<string, Promise<PdfLogo | null>>()

/** Loads the company logo once, scaled down so the PDF stays small. */
function loadLogo(company: string): Promise<PdfLogo | null> {
  let p = logos.get(company)
  if (!p) {
    p = (async () => {
      const img = new Image()
      img.src = company === "links" ? "/linkslogo.png" : "/manilal-legacy-logo.jpg"
      await img.decode()
      const k = Math.min(1, 600 / Math.max(img.naturalWidth, img.naturalHeight))
      const c = document.createElement("canvas")
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k)
      const g = c.getContext("2d")!
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height)
      g.drawImage(img, 0, 0, c.width, c.height)
      return { data: c.toDataURL("image/jpeg", 0.9), format: "JPEG" as const, w: c.width, h: c.height }
    })().catch(() => { logos.delete(company); return null })
    logos.set(company, p)
  }
  return p
}

export async function rateSheetPdf(s: CustomerSheet, company: string): Promise<jsPDF> {
  return buildRateSheetPdf(s, company, await loadLogo(company))
}
