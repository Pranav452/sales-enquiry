"use client"

// MapLibre world map for the Freehand live map. Adapted from the links-demo LiveMap (route casing +
// sailed/remaining line, fleet circle layers, ship glyph marker, fitBounds camera) and restyled to
// Sales Bridge tokens (light / dark / pink). Loaded only through next/dynamic (ssr: false).
//
// Rendering is on demand: no animation loop. Positions move when the parent passes new props
// (the IST clock ticks once a minute). Basemap = bundled Natural Earth GeoJSON from /public/geo:
// 110m on the zoomed-out globe, swapped for 50m the first time the user zooms in.

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import {
  LngLatBounds, Map as MlMap, Marker,
  type FitBoundsOptions, type GeoJSONSource, type MapLayerMouseEvent, type StyleSpecification,
} from "maplibre-gl"
import "maplibre-gl/dist/maplibre-gl.css"
import { Globe2, LocateFixed, Map as MapIcon, Minus, Plus } from "lucide-react"
import { cn } from "@/lib/utils"
import { headingAt, pointAt, sliceTo, type Pt } from "@/lib/freehand-lanes"

export interface MapFleetDot { id: string; lng: number; lat: number }
export interface MapFocus {
  id: string
  /** Dense [lng, lat] sea lane, POL → POD. */
  route: Pt[]
  /** Share of the voyage elapsed, 0..1. */
  progress: number
  origin: string
  dest: string
}

const LAND_LO = "/geo/land-110m.json"
const LAND_HI = "/geo/land-50m.json"
const BORDERS_LO = "/geo/borders-110m.json"
const BORDERS_HI = "/geo/borders-50m.json"
const HI_RES_ZOOM = 2.6

// ─── Palette from the theme tokens ─────────────────────────────

type Rgb = [number, number, number]
const WHITE: Rgb = [255, 255, 255]

function hslToRgb(h: number, s: number, l: number): Rgb {
  const S = s / 100
  const L = l / 100
  const k = (n: number) => (n + h / 30) % 12
  const a = S * Math.min(L, 1 - L)
  const f = (n: number) => L - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return [f(0) * 255, f(8) * 255, f(4) * 255]
}

/** Reads a "H S% L%" token from :root (follows the .dark / .pink class). */
function token(styles: CSSStyleDeclaration, name: string, fallback: Rgb): Rgb {
  const m = styles.getPropertyValue(`--${name}`).trim().match(/^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/)
  return m ? hslToRgb(Number(m[1]), Number(m[2]), Number(m[3])) : fallback
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const lum = (c: Rgb) => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255
const rgba = (c: Rgb, a = 1) => `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}, ${a})`

interface Palette { bg: string; sea: string; land: string; coast: string; border: string; route: string; casing: string; vessel: string; halo: string; stroke: string }

function readPalette(): Palette {
  const st = getComputedStyle(document.documentElement)
  const bg = token(st, "background", WHITE)
  const card = token(st, "card", bg)
  const fg = token(st, "foreground", [15, 23, 42])
  const primary = token(st, "primary", [59, 130, 246])
  const topbar = token(st, "topbar", [14, 70, 170])
  const danger = token(st, "destructive", [239, 68, 68])
  const dark = lum(bg) < 0.5
  const land = dark ? mix(card, fg, 0.08) : mix(card, WHITE, 0.7)
  const sea = mix(bg, primary, dark ? 0.1 : 0.12)
  // The selected lane: deep blue on the light theme (topbar), brighter primary on dark, a deep tint on pink.
  const route = dark ? primary : lum(topbar) > 0.45 ? mix(primary, fg, 0.45) : topbar
  return {
    bg: rgba(bg),
    sea: rgba(sea),
    land: rgba(land),
    coast: rgba(mix(land, primary, dark ? 0.35 : 0.28)),
    border: rgba(mix(land, fg, dark ? 0.22 : 0.16)),
    route: rgba(route),
    casing: rgba(dark ? sea : WHITE, dark ? 0.9 : 1),
    vessel: rgba(danger),
    halo: rgba(danger, 0.2),
    stroke: rgba(dark ? fg : WHITE),
  }
}

function buildStyle(p: Palette): StyleSpecification {
  return {
    version: 8,
    sources: {
      land: { type: "geojson", data: LAND_LO, attribution: "Natural Earth" },
      borders: { type: "geojson", data: BORDERS_LO },
    },
    layers: [
      { id: "sea", type: "background", paint: { "background-color": p.sea } },
      { id: "land", type: "fill", source: "land", paint: { "fill-color": p.land } },
      { id: "coast", type: "line", source: "land", paint: { "line-color": p.coast, "line-width": 0.9 } },
      { id: "borders", type: "line", source: "borders", paint: { "line-color": p.border, "line-width": 0.7, "line-dasharray": [2, 2] } },
    ],
  }
}

// ─── DOM markers (colours via CSS variables set on the map container) ──

function shipEl(): HTMLElement {
  const d = document.createElement("div")
  d.className = "pointer-events-none relative flex items-center justify-center"
  d.innerHTML = `<div class="absolute h-14 w-14 rounded-full border" style="background:var(--fhm-halo);border-color:var(--fhm-vessel)"></div>
    <div data-ship style="filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))"><svg width="34" height="13" viewBox="0 0 34 13" aria-hidden="true">
      <path d="M1 6.5L5 2h24l4 4.5L29 11H5L1 6.5z" stroke-width="1" style="fill:var(--fhm-route);stroke:var(--fhm-stroke)"/>
      <rect x="7" y="4" width="4" height="5" style="fill:var(--fhm-vessel)"/><rect x="12" y="4" width="4" height="5" style="fill:var(--fhm-stroke)"/>
      <rect x="17" y="4" width="4" height="5" style="fill:var(--fhm-coast)"/><rect x="22" y="4" width="4" height="5" style="fill:var(--fhm-stroke)"/></svg></div>`
  return d
}

function pinEl(label: string): HTMLElement {
  const d = document.createElement("div")
  d.className = "pointer-events-none flex items-center gap-1.5"
  const dot = document.createElement("span")
  dot.className = "block h-3 w-3 rounded-full border-[3px] shadow"
  dot.setAttribute("style", "background:var(--fhm-stroke);border-color:var(--fhm-route)")
  const text = document.createElement("span")
  text.className = "whitespace-nowrap rounded-md bg-foreground px-1.5 py-0.5 font-mono text-[11px] font-medium text-background shadow"
  text.textContent = label
  d.append(dot, text)
  return d
}

const wrapLng = (lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180
const emptyFc = (): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features: [] })
const line = (coords: Pt[]): GeoJSON.Feature<GeoJSON.LineString> => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } })

// ─── Imperative controller (kept out of React state) ───────────

class FleetMap {
  readonly m: MlMap
  private ready = false
  private hiRes = false
  private fleet: MapFleetDot[] = []
  private focus: MapFocus | null = null
  private pinsFor: string | null = null
  private ship: Marker | null = null
  private shipOn = false
  private pins: Marker[] = []
  private reduceMotion = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
  /** Right-hand space covered by the popup card, so the camera frames the lane beside it. */
  popupRight = 0
  onSelect: (id: string) => void = () => {}

  constructor(private box: HTMLDivElement, onFail: () => void) {
    const p = readPalette()
    this.setVars(p)
    this.m = new MlMap({
      container: box,
      style: buildStyle(p),
      center: [75, 15],
      zoom: box.clientWidth < 640 ? 0.6 : 1.2,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      maxPitch: 0,
    })
    this.m.touchZoomRotate.disableRotation()
    this.m.on("error", (e) => {
      if (/webgl/i.test(String(e?.error?.message ?? ""))) onFail()
    })
    this.m.on("load", () => this.onLoad(p))
    this.m.on("zoomend", () => {
      if (this.hiRes || this.m.getZoom() < HI_RES_ZOOM) return
      this.hiRes = true
      ;(this.m.getSource("land") as GeoJSONSource | undefined)?.setData(LAND_HI)
      ;(this.m.getSource("borders") as GeoJSONSource | undefined)?.setData(BORDERS_HI)
    })
  }

  private onLoad(p: Palette) {
    const m = this.m
    try { m.setProjection({ type: "globe" }) } catch { /* flat fallback */ }
    this.setSky(p)
    m.addSource("route", { type: "geojson", data: emptyFc() })
    m.addSource("done", { type: "geojson", data: emptyFc() })
    m.addSource("fleet", { type: "geojson", data: emptyFc() })
    const round = { "line-cap": "round", "line-join": "round" } as const
    m.addLayer({ id: "route-casing", type: "line", source: "route", layout: round, paint: { "line-color": p.casing, "line-width": 7 } })
    m.addLayer({ id: "route-rest", type: "line", source: "route", layout: round, paint: { "line-color": p.route, "line-width": 2.5, "line-dasharray": [1.6, 1.6], "line-opacity": 0.85 } })
    m.addLayer({ id: "route-done", type: "line", source: "done", layout: round, paint: { "line-color": p.route, "line-width": 3.5 } })
    m.addLayer({ id: "fleet-halo", type: "circle", source: "fleet", paint: { "circle-color": p.vessel, "circle-opacity": 0.18, "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 9, 4, 13, 8, 18] } })
    m.addLayer({ id: "fleet", type: "circle", source: "fleet", paint: {
      "circle-color": p.vessel, "circle-stroke-color": p.stroke, "circle-stroke-width": 2,
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 4.5, 4, 6, 8, 8],
    } })
    m.on("mouseenter", "fleet-halo", () => { m.getCanvas().style.cursor = "pointer" })
    m.on("mouseleave", "fleet-halo", () => { m.getCanvas().style.cursor = "" })
    m.on("click", "fleet-halo", (e: MapLayerMouseEvent) => {
      const id = e.features?.[0]?.properties?.id
      if (id != null) this.onSelect(String(id))
    })
    this.ready = true
    this.drawFleet()
    this.drawFocus(true)
  }

  private setVars(p: Palette) {
    const s = this.box.style
    s.setProperty("--fhm-route", p.route)
    s.setProperty("--fhm-vessel", p.vessel)
    s.setProperty("--fhm-halo", p.halo)
    s.setProperty("--fhm-stroke", p.stroke)
    s.setProperty("--fhm-coast", p.coast)
    s.background = p.bg
  }

  private setSky(p: Palette) {
    try {
      // Flat sky, no atmosphere glow: the globe sits on the page background.
      this.m.setSky({ "sky-color": p.bg, "horizon-color": p.bg, "fog-color": p.bg, "atmosphere-blend": 0 })
    } catch { /* optional */ }
  }

  /** Theme switched: repaint layers + marker variables. */
  applyTheme() {
    const p = readPalette()
    this.setVars(p)
    if (!this.ready) return
    const m = this.m
    m.setPaintProperty("sea", "background-color", p.sea)
    m.setPaintProperty("land", "fill-color", p.land)
    m.setPaintProperty("coast", "line-color", p.coast)
    m.setPaintProperty("borders", "line-color", p.border)
    m.setPaintProperty("route-casing", "line-color", p.casing)
    m.setPaintProperty("route-rest", "line-color", p.route)
    m.setPaintProperty("route-done", "line-color", p.route)
    m.setPaintProperty("fleet-halo", "circle-color", p.vessel)
    m.setPaintProperty("fleet", "circle-color", p.vessel)
    m.setPaintProperty("fleet", "circle-stroke-color", p.stroke)
    this.setSky(p)
  }

  setFleet(fleet: MapFleetDot[]) {
    this.fleet = fleet
    if (this.ready) this.drawFleet()
  }

  setFocus(focus: MapFocus | null) {
    const fly = (focus?.id ?? null) !== (this.focus?.id ?? null)
    this.focus = focus
    if (!this.ready) return
    this.drawFleet()
    this.drawFocus(fly)
  }

  private drawFleet() {
    const sel = this.focus?.id
    const fc: GeoJSON.FeatureCollection<GeoJSON.Point> = {
      type: "FeatureCollection",
      features: this.fleet
        .filter((d) => d.id !== sel)
        .map((d) => ({ type: "Feature", properties: { id: d.id }, geometry: { type: "Point", coordinates: [wrapLng(d.lng), d.lat] } })),
    }
    ;(this.m.getSource("fleet") as GeoJSONSource | undefined)?.setData(fc)
  }

  private drawFocus(fly: boolean) {
    const m = this.m
    const f = this.focus
    const route = f && f.route.length > 1 ? f.route : null
    ;(m.getSource("route") as GeoJSONSource | undefined)?.setData(route ? line(route) : emptyFc())
    ;(m.getSource("done") as GeoJSONSource | undefined)?.setData(route && f ? line(sliceTo(route, f.progress)) : emptyFc())

    const key = route && f ? `${f.id}|${f.origin}|${f.dest}` : null
    if (key !== this.pinsFor) {
      this.pins.forEach((p) => p.remove())
      this.pins = []
      if (route && f) {
        this.pins.push(new Marker({ element: pinEl(f.origin), anchor: "left", offset: [-6, 0] }).setLngLat(route[0]).addTo(m))
        this.pins.push(new Marker({ element: pinEl(f.dest), anchor: "left", offset: [-6, 0] }).setLngLat(route[route.length - 1]).addTo(m))
      }
      this.pinsFor = key
    }

    if (route && f) {
      if (!this.ship) this.ship = new Marker({ element: shipEl() })
      const [lng, lat] = pointAt(route, f.progress)
      this.ship.setLngLat([wrapLng(lng), lat])
      if (!this.shipOn) { this.ship.addTo(m); this.shipOn = true }
      const glyph = this.ship.getElement().querySelector<HTMLElement>("[data-ship]")
      if (glyph) glyph.style.transform = `rotate(${headingAt(route, f.progress) - m.getBearing()}deg)`
    } else if (this.shipOn) {
      this.ship?.remove()
      this.shipOn = false
    }

    if (fly) {
      if (route) this.frameFocus()
      else this.frameFleet()
    }
  }

  // fitBounds throws when the container is tiny or the padding exceeds it — fall back to jumpTo.
  private safeFit(b: LngLatBounds, opts: FitBoundsOptions) {
    const m = this.m
    m.resize()
    const c = m.getContainer()
    const pad = opts.padding
    const padW = typeof pad === "number" ? pad * 2 : (pad?.left ?? 0) + (pad?.right ?? 0)
    const padH = typeof pad === "number" ? pad * 2 : (pad?.top ?? 0) + (pad?.bottom ?? 0)
    const options = { ...opts, duration: this.reduceMotion ? 0 : opts.duration }
    if (c.clientWidth <= padW + 40 || c.clientHeight <= padH + 40) {
      m.jumpTo({ center: b.getCenter(), zoom: 1.4 })
      return
    }
    try {
      if (m.cameraForBounds(b, options)) m.fitBounds(b, options)
      else m.jumpTo({ center: b.getCenter(), zoom: 1.4 })
    } catch {
      m.jumpTo({ center: b.getCenter(), zoom: 1.4 })
    }
  }

  frameFocus() {
    const f = this.focus
    if (!f || f.route.length < 2) return this.frameFleet()
    const b = f.route.reduce((a, c) => a.extend(c), new LngLatBounds(f.route[0], f.route[0]))
    const c = this.m.getContainer()
    // The popup floats over the map from the sm breakpoint (640px viewport); below that it sits under the map.
    const besidePopup = this.popupRight > 0 && window.innerWidth >= 640 && c.clientWidth - this.popupRight >= 360
    const padding = besidePopup
      ? { top: 70, bottom: 50, left: 50, right: this.popupRight + 30 }
      : c.clientWidth < 640
        ? { top: 100, bottom: 40, left: 30, right: 56 }
        : { top: 70, bottom: 50, left: 60, right: 70 }
    this.safeFit(b, { padding, maxZoom: 6, duration: 1600 })
  }

  frameFleet() {
    const pts = this.fleet
    if (!pts.length) {
      this.m.easeTo({ center: [75, 15], zoom: this.m.getContainer().clientWidth < 640 ? 0.6 : 1.2, duration: this.reduceMotion ? 0 : 1200 })
      return
    }
    const b = pts.reduce((a, p) => a.extend([wrapLng(p.lng), p.lat]), new LngLatBounds([wrapLng(pts[0].lng), pts[0].lat], [wrapLng(pts[0].lng), pts[0].lat]))
    this.safeFit(b, { padding: 70, maxZoom: 3.2, duration: 1600 })
  }

  zoomBy(d: number) {
    if (d > 0) this.m.zoomIn()
    else this.m.zoomOut()
  }

  setGlobe(on: boolean) {
    try { this.m.setProjection({ type: on ? "globe" : "mercator" }) } catch { /* unsupported */ }
  }

  destroy() {
    this.pins.forEach((p) => p.remove())
    this.ship?.remove()
    this.m.remove()
  }
}

function hasWebGL(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2") ?? document.createElement("canvas").getContext("webgl")
    gl?.getExtension("WEBGL_lose_context")?.loseContext()
    return !!gl
  } catch {
    return false
  }
}

const ctrlBtn =
  "grid h-9 w-9 place-items-center rounded-lg border border-border bg-card/95 text-foreground shadow-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

/** Map + overlay chips + controls. The parent positions it (absolute inset-0 inside a relative box). */
export default function MapCanvas({ fleet, focus, onSelect, clock, atSea, notDrawn, popupRight }: {
  fleet: MapFleetDot[]
  focus: MapFocus | null
  onSelect: (id: string) => void
  /** Current IST time, already formatted. */
  clock: string
  /** Shipments on the water. */
  atSea: number
  /** On the water but without a recognised POL / POD. */
  notDrawn: number
  /** Width (px) the popup card covers on the right, on wide screens. */
  popupRight: number
}) {
  const box = useRef<HTMLDivElement>(null)
  const ctl = useRef<FleetMap | null>(null)
  const onSelectRef = useRef(onSelect)
  const [failed, setFailed] = useState(() => !hasWebGL())
  const [globe, setGlobe] = useState(true)

  useEffect(() => {
    if (failed || !box.current || ctl.current) return
    let map: FleetMap
    try {
      map = new FleetMap(box.current, () => setFailed(true))
    } catch {
      void Promise.resolve().then(() => setFailed(true))
      return
    }
    ctl.current = map
    map.onSelect = (id) => onSelectRef.current(id)
    if (process.env.NODE_ENV !== "production") (window as unknown as { __fhMap?: MlMap }).__fhMap = map.m
    const ro = new ResizeObserver(() => map.m.resize())
    ro.observe(box.current)
    // Theme toggles swap the class on <html>; repaint from the new tokens.
    const mo = new MutationObserver(() => map.applyTheme())
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
    return () => {
      ro.disconnect()
      mo.disconnect()
      map.destroy()
      ctl.current = null
    }
  }, [failed])

  useLayoutEffect(() => { onSelectRef.current = onSelect })
  useEffect(() => { ctl.current?.setFleet(fleet) }, [fleet, failed])
  useEffect(() => {
    const map = ctl.current
    if (!map) return
    map.popupRight = popupRight // before setFocus: the camera frames the lane beside the popup
    map.setFocus(focus)
  }, [focus, popupRight, failed])

  if (failed) {
    return (
      <div className="absolute inset-0 grid place-items-center bg-muted/60 p-6 text-center text-sm text-muted-foreground">
        The map needs WebGL, which this browser has turned off. The shipment list still works.
      </div>
    )
  }

  return (
    <div className="absolute inset-0 overflow-hidden">
      <div ref={box} className="absolute inset-0 h-full w-full" />

      <div className="pointer-events-none absolute left-3 top-3 z-[5] flex flex-col items-start gap-2">
        <div className="rounded-lg border border-border bg-card/95 px-3 py-2 text-xs shadow-sm">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <span className="h-2 w-2 rounded-full bg-destructive" aria-hidden />
            Live · fleet clock
          </div>
          <div className="mt-0.5 font-mono tabular-nums text-muted-foreground">{clock}</div>
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-border bg-card/95 px-3 py-1.5 text-xs shadow-sm">
          <span className="h-2.5 w-2.5 rounded-full border border-card bg-destructive" aria-hidden />
          <span className="font-medium uppercase tracking-wide text-muted-foreground">At sea</span>
          <span className="font-semibold tabular-nums text-foreground">{atSea}</span>
          {notDrawn > 0 && <span className="text-muted-foreground">· {notDrawn} not drawn</span>}
        </div>
      </div>

      <div className="absolute right-3 top-3 z-[5] flex flex-col gap-2 sm:bottom-9 sm:top-auto">
        <button type="button" className={ctrlBtn} title="Zoom in" aria-label="Zoom in" onClick={() => ctl.current?.zoomBy(1)}>
          <Plus className="h-4 w-4" />
        </button>
        <button type="button" className={ctrlBtn} title="Zoom out" aria-label="Zoom out" onClick={() => ctl.current?.zoomBy(-1)}>
          <Minus className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={ctrlBtn}
          title={focus ? "Recenter on the selected shipment" : "Frame every vessel"}
          aria-label={focus ? "Recenter on the selected shipment" : "Frame every vessel"}
          onClick={() => ctl.current?.frameFocus()}
        >
          <LocateFixed className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={cn(ctrlBtn, !globe && "text-primary")}
          title={globe ? "Switch to a flat map" : "Switch to the globe"}
          aria-label={globe ? "Switch to a flat map" : "Switch to the globe"}
          aria-pressed={!globe}
          onClick={() => {
            const next = !globe
            setGlobe(next)
            ctl.current?.setGlobe(next)
          }}
        >
          {globe ? <MapIcon className="h-4 w-4" /> : <Globe2 className="h-4 w-4" />}
        </button>
      </div>
    </div>
  )
}
