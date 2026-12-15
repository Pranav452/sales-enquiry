// Freehand live map — sea-lane network + polyline helpers.
//
// Ported from the links-demo live map (lib/geo.ts + the corridor tables in lib/data.ts and
// scripts/bajaj_tables.py): vessels are drawn on hand-written sea corridors, never on straight
// lines across land. links-demo only routes out of Nhava Sheva; here the corridors are joined
// into one graph so any POL → POD pair is routed (Dijkstra by great-circle length).
//
// Authoring order is [lat, lon] (like the reference tables); everything returned is [lng, lat]
// (MapLibre order). Edges are checked against Natural Earth 50m land (see the validation note
// at the bottom). Imported only by the map tab (code-split), never by the main bundle.

/** [lng, lat] — MapLibre order. */
export type Pt = [number, number]
/** [lat, lon] — authoring order. */
export type LL = [number, number]

// ─── Polyline helpers (adapted from links-demo lib/geo.ts) ─────

/** Keeps longitudes continuous so long lanes (transpacific) don't wrap the globe. */
export function unwrap(pts: Pt[]): Pt[] {
  if (!pts.length) return []
  const out: Pt[] = [pts[0]]
  for (let i = 1; i < pts.length; i++) {
    let lng = pts[i][0]
    const prev = out[i - 1][0]
    while (lng - prev > 180) lng -= 360
    while (prev - lng > 180) lng += 360
    out.push([lng, pts[i][1]])
  }
  return out
}

/** Linear interpolation between waypoints, ~`step`° spacing. */
export function densify(wp: Pt[], step = 1.5): Pt[] {
  if (wp.length < 2) return wp.slice()
  const out: Pt[] = []
  for (let i = 1; i < wp.length; i++) {
    const a = wp[i - 1]
    const b = wp[i]
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step))
    for (let k = 0; k < n; k++) {
      out.push([+(a[0] + ((b[0] - a[0]) * k) / n).toFixed(3), +(a[1] + ((b[1] - a[1]) * k) / n).toFixed(3)])
    }
  }
  out.push(wp[wp.length - 1])
  return out
}

/** Segment lengths with longitude scaled by cos(lat), so progress is proportional to sea miles. */
function segs(route: Pt[]) {
  const s: number[] = []
  let t = 0
  for (let i = 1; i < route.length; i++) {
    const [x0, y0] = route[i - 1]
    const [x1, y1] = route[i]
    const k = Math.cos((((y0 + y1) / 2) * Math.PI) / 180)
    const d = Math.hypot((x1 - x0) * k, y1 - y0)
    s.push(d)
    t += d
  }
  return { s, t }
}

/** Point at `progress` (0..1) along a polyline. */
export function pointAt(route: Pt[], progress: number): Pt {
  if (!route.length) return [0, 0]
  if (route.length === 1) return route[0]
  const { s, t } = segs(route)
  if (!t) return route[0]
  let d = t * Math.max(0, Math.min(1, progress))
  for (let i = 0; i < s.length; i++) {
    if (d <= s[i] || i === s.length - 1) {
      const k = s[i] ? Math.min(1, d / s[i]) : 0
      const a = route[i]
      const b = route[i + 1]
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]
    }
    d -= s[i]
  }
  return route[route.length - 1]
}

/** The route up to `progress` (sailed part), ending exactly at pointAt(progress). */
export function sliceTo(route: Pt[], progress: number): Pt[] {
  if (route.length < 2) return route.slice()
  const { s, t } = segs(route)
  let d = t * Math.max(0, Math.min(1, progress))
  const out: Pt[] = [route[0]]
  for (let i = 0; i < s.length; i++) {
    if (d <= s[i]) {
      out.push(pointAt(route, progress))
      return out
    }
    d -= s[i]
    out.push(route[i + 1])
  }
  return out
}

/** Heading in degrees (clockwise from east) at `progress`, for a glyph pointing east at rest. */
export function headingAt(route: Pt[], progress: number): number {
  if (route.length < 2) return 0
  const { s, t } = segs(route)
  let d = t * Math.max(0, Math.min(1, progress))
  let idx = s.length - 1
  for (let i = 0; i < s.length; i++) {
    if (d <= s[i]) { idx = i; break }
    d -= s[i]
  }
  const [x0, y0] = route[idx]
  const [x1, y1] = route[idx + 1]
  const k = Math.cos((((y0 + y1) / 2) * Math.PI) / 180)
  return (Math.atan2(-(y1 - y0), (x1 - x0) * k) * 180) / Math.PI
}

/** Great-circle km between [lat, lon] points. */
export function havKm(a: LL, b: LL): number {
  const R = 6371
  const r = Math.PI / 180
  const dla = (b[0] - a[0]) * r
  const dlo = (b[1] - a[1]) * r
  const x = Math.sin(dla / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dlo / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)))
}

// ─── Sea-lane network ──────────────────────────────────────────
// Nodes are open-water junctions; corridor geometry from the reference is reused where it exists
// (Suez / Red Sea / Med / Iberia / Biscay / Channel, Malacca, South China Sea, Cape, transpacific).

export const SEA_NODES: Record<string, LL> = {
  // Arabian Sea / west India
  inKutch: [21.0, 67.5], inMumbai: [17.5, 71.5], inGoa: [15.0, 72.4], inKarnataka: [12.0, 73.8], inKerala: [8.0, 76.0],
  arabC: [15.5, 62.0], arabS: [10.0, 62.0], omanMouth: [22.6, 60.4], omanGulf: [24.7, 58.0], hormuz: [26.55, 56.5],
  gulfE: [26.1, 55.4], gulfC: [26.4, 52.6], gulfN: [28.9, 49.4],
  // Gulf of Aden / Red Sea / Suez
  adenE: [12.8, 51.0], adenW: [12.1, 44.5], bab: [12.55, 43.35], redS: [13.9, 42.4], redC: [21.4, 38.0], gubal: [27.7, 34.1],
  suezS: [29.85, 32.57],
  // Sri Lanka / Bay of Bengal
  lkWest: [6.0, 78.5], lkSouth: [5.6, 80.6], lkEast: [5.7, 82.4], bobWest: [12.5, 81.5], bobC: [15.0, 86.0], bobNorth: [19.6, 88.0],
  bobSouth: [7.5, 88.0], tenDegree: [9.9, 92.6], aceh: [6.2, 94.4], andaman: [12.0, 96.0],
  // Malacca / Singapore / Indonesia
  malN: [4.8, 99.0], malC: [2.9, 100.9], malS: [1.9, 102.2], sgW: [1.15, 103.65], sgp: [1.2, 103.85], sgE: [1.27, 104.35], sgOut: [1.6, 104.7],
  bintanE: [0.9, 104.95], gaspar: [-2.4, 107.2], javaW: [-5.0, 107.0], javaC: [-5.3, 110.5], javaE: [-6.3, 113.0], sunda: [-6.9, 105.0],
  // South China Sea / Gulf of Thailand / Philippines
  scsS: [5.5, 105.8], scsC: [12.0, 110.8], scsN: [18.0, 115.5], gtS: [7.0, 103.5], gtC: [9.5, 102.0], gtN: [11.8, 101.0],
  vnS: [8.6, 107.2], vnC: [16.0, 109.2], tonkin: [18.8, 107.6], prd: [21.6, 114.4], phW: [14.0, 119.5], sulu: [8.5, 121.0], balabac: [7.6, 117.0],
  // Taiwan Strait / East China Sea / Yellow Sea
  twS: [22.8, 118.8], twM: [24.3, 119.5], twN: [25.7, 120.6], ecsS: [27.5, 121.8], ecs: [30.0, 123.3], ecsN: [32.5, 124.0],
  ySea: [35.5, 123.5], yNorth: [37.3, 123.4], bohaiStr: [38.55, 121.05], bohai: [38.7, 119.6], kStrait: [34.6, 128.9],
  // Japan
  jpW: [30.6, 129.3], osumi: [30.92, 130.82], jpSE1: [31.5, 131.8], jpSE2: [32.4, 132.9], kii: [33.2, 135.3], jpKumano: [33.6, 136.6],
  izu: [34.3, 138.6], tokyoApp: [34.85, 139.65],
  // North Pacific / Americas west
  npac1: [36.0, 150.0], npac2: [42.0, -178.0], npac3: [40.0, -150.0], jdf: [48.45, -125.2], laOff: [32.3, -118.0],
  bajaN: [27.0, -116.0], bajaS: [22.5, -110.5], mexW: [18.0, -105.0], gtmW: [14.0, -93.0], pacPanama: [7.0, -79.8],
  pacColombia: [4.0, -79.0], pacEcuador: [-3.0, -82.5], pacPeru: [-12.0, -78.5], pacChileN: [-25.0, -72.0], pacChile: [-33.5, -72.5],
  // Caribbean / Gulf of Mexico / US east
  colonN: [9.6, -79.9], caribW: [11.2, -77.5], caribC: [14.5, -72.5], caribNW: [17.0, -83.0], yucatan: [21.8, -86.0], gomC: [25.5, -88.0],
  keyWest: [24.3, -81.8], floridaS: [25.0, -80.0], floridaN: [27.0, -79.7], usSE: [31.5, -79.5], hatteras: [35.0, -74.8], usMid: [36.8, -75.2],
  usNY: [40.2, -73.4], nsE: [43.5, -63.0], cabot: [47.35, -59.9], anegada: [18.5, -63.7],
  // Atlantic
  atlW: [38.0, -65.0], atlC: [36.5, -40.0], atlE: [36.0, -14.0], atlSE: [5.0, -25.0], brNE: [-7.0, -34.0], brE: [-13.5, -37.8],
  brRio: [-23.6, -42.5], brSE: [-25.0, -45.0], plate: [-35.4, -55.0], satl: [-30.0, -10.0],
  // West Africa
  canE: [27.9, -13.35], canS: [26.5, -15.5], wafBlanc: [21.0, -17.9], dakar: [14.6, -17.8], bissau: [11.0, -17.8], sierra: [8.0, -14.5],
  liberia: [5.5, -11.5], palmas: [4.0, -7.8], ivory: [4.8, -4.0], ghana: [5.0, 0.0], lagosOff: [5.8, 3.3], bight: [3.0, 5.5],
  gabon: [-1.0, 8.2], congo: [-6.0, 11.5], angola: [-9.0, 12.5], namibia: [-20.0, 10.5], capeW: [-34.5, 17.8],
  // Southern / East Africa
  capeS: [-35.1, 20.0], capePE: [-34.4, 26.0], natal: [-30.5, 31.5], mozS: [-25.5, 34.0], mozC: [-19.0, 37.5], mozN: [-14.0, 41.8],
  eafS: [-9.0, 41.0], eafC: [-4.5, 41.5], eafN: [2.0, 49.0], mascarene: [-15.0, 58.0], agulhasE: [-28.0, 46.0],
  // Indian Ocean → Australia / NZ
  ioC: [-10.0, 95.0], ioSE: [-30.0, 110.0], leeuwin: [-35.6, 114.8], ausBight: [-37.0, 130.0], otway: [-39.2, 142.5],
  bass: [-39.5, 145.6], bassE: [-39.0, 148.5], gabo: [-37.8, 150.4], nswN: [-30.0, 154.0], tasman: [-38.0, 165.0],
  nzNorth: [-34.0, 173.5], nzEast: [-35.9, 176.0], cook: [-41.05, 174.55], nzWest: [-40.2, 172.6],
  // Mediterranean
  gibW: [35.95, -6.3], gib: [35.95, -5.55], gibE: [36.0, -4.9], medAlboran: [36.1, -2.5], medPalos: [37.35, -0.4], medIbiza: [38.7, 0.75],
  medBalN: [40.6, 2.6], medLion: [42.3, 4.6], medLigur: [43.2, 8.5], medSardW: [40.8, 7.6], medSardS: [38.6, 8.6], medAlgeria: [37.0, 2.0],
  medTunis: [37.6, 10.0], medSicilyCh: [37.15, 11.6], medTyrrS: [38.4, 11.9], medTyrrC: [39.8, 12.6], medMaltaW: [36.3, 13.2],
  medMaltaE: [35.6, 15.2], medIonian: [37.0, 17.0], medOtranto: [40.1, 18.95], medAdrC: [42.2, 16.8], medAdrN: [43.9, 13.9],
  medCreteW: [35.2, 22.6], medCreteS: [33.9, 24.0], medLevant: [32.6, 30.0], medPortSaid: [31.6, 32.3], medCyprusS: [33.9, 33.0],
  aegSW: [36.2, 23.6], aegN: [39.6, 25.7], marmara: [40.75, 28.3], blackSea: [42.5, 29.6],
  // Atlantic Europe / North Sea / Baltic
  iberiaS: [36.7, -9.3], iberiaW: [39.5, -10.0], iberiaN: [43.4, -9.9], biscay: [46.5, -6.5], ushant: [48.6, -6.0], channelW: [49.7, -4.5],
  channelM: [50.2, -1.5], channelE: [50.4, 0.5], dover: [51.0, 1.5], nsS: [51.9, 2.9], nsC: [53.0, 3.8], germanBight: [54.1, 7.4],
  nsN: [56.5, 6.5], skagerrak: [57.7, 9.0], skagen: [57.95, 10.9], kattegatN: [57.3, 11.4], kattegatS: [56.3, 12.0],
  oresundS: [55.25, 12.95], balticSW: [54.9, 13.8], balticS: [55.2, 16.0], balticSE: [55.3, 18.5], balticC: [56.5, 19.6],
  balticN: [58.5, 20.5], gofW: [59.45, 22.8], gofC: [59.75, 24.0],
}

interface Edge { a: string; b: string; via?: LL[]; /** narrow strait / canal / river — drawn as-is, skipped by the land check */ channel?: boolean }

export const SEA_EDGES: Edge[] = [
  // west India / Arabian Sea / Gulf
  { a: "inKutch", b: "inMumbai" }, { a: "inMumbai", b: "inGoa" }, { a: "inGoa", b: "inKarnataka" }, { a: "inKarnataka", b: "inKerala" },
  { a: "inKerala", b: "lkWest" }, { a: "inKutch", b: "omanMouth" }, { a: "inKutch", b: "arabC" }, { a: "inMumbai", b: "arabC" },
  { a: "inGoa", b: "arabC" }, { a: "inKarnataka", b: "arabS" }, { a: "inKerala", b: "arabS" }, { a: "arabC", b: "omanMouth" },
  { a: "arabC", b: "adenE" }, { a: "arabS", b: "adenE" }, { a: "arabS", b: "eafN" }, { a: "arabC", b: "arabS" },
  { a: "omanMouth", b: "omanGulf" }, { a: "omanGulf", b: "hormuz", via: [[26.0, 56.95]] }, { a: "hormuz", b: "gulfE" },
  { a: "gulfE", b: "gulfC" }, { a: "gulfC", b: "gulfN" },
  // Aden / Red Sea / Suez → Med
  { a: "adenE", b: "adenW" }, { a: "adenW", b: "bab" }, { a: "bab", b: "redS" }, { a: "redS", b: "redC", via: [[17.5, 39.8]] },
  { a: "redC", b: "gubal", via: [[23.5, 36.6]] }, { a: "gubal", b: "suezS", via: [[28.2, 33.3], [29.0, 32.75]] },
  { a: "suezS", b: "medPortSaid", via: [[30.6, 32.33], [31.3, 32.33]], channel: true },
  // Sri Lanka / Bay of Bengal / Andaman Sea
  { a: "lkWest", b: "lkSouth" }, { a: "lkSouth", b: "lkEast" }, { a: "lkEast", b: "bobWest" }, { a: "lkEast", b: "bobSouth" },
  { a: "lkSouth", b: "bobSouth" }, { a: "bobWest", b: "bobC" }, { a: "bobC", b: "bobNorth" }, { a: "bobC", b: "bobSouth" },
  { a: "bobWest", b: "aceh" }, { a: "bobSouth", b: "aceh" }, { a: "bobNorth", b: "tenDegree" }, { a: "bobC", b: "tenDegree" },
  { a: "tenDegree", b: "andaman" }, { a: "tenDegree", b: "aceh", via: [[9.0, 94.0]] }, { a: "tenDegree", b: "malN" }, { a: "andaman", b: "malN" }, { a: "aceh", b: "malN" },
  { a: "lkSouth", b: "ioC" }, { a: "aceh", b: "ioC" }, { a: "lkSouth", b: "mascarene" },
  // Malacca / Singapore / Indonesia
  { a: "malN", b: "malC" }, { a: "malC", b: "malS" }, { a: "malS", b: "sgW" }, { a: "sgW", b: "sgp", channel: true },
  { a: "sgp", b: "sgE", channel: true }, { a: "sgE", b: "sgOut" }, { a: "sgOut", b: "bintanE" }, { a: "bintanE", b: "gaspar" },
  { a: "gaspar", b: "javaW" }, { a: "javaW", b: "javaC" }, { a: "javaC", b: "javaE" },
  { a: "javaW", b: "sunda", via: [[-5.95, 105.85]], channel: true }, { a: "sunda", b: "ioC" }, { a: "sunda", b: "ioSE" },
  // South China Sea / Gulf of Thailand / Vietnam / Philippines
  { a: "sgOut", b: "scsS" }, { a: "scsS", b: "gtS" }, { a: "sgOut", b: "gtS" }, { a: "gtS", b: "gtC" }, { a: "gtC", b: "gtN" },
  { a: "scsS", b: "vnS" }, { a: "vnS", b: "scsC" }, { a: "scsS", b: "scsC" }, { a: "scsC", b: "vnC" }, { a: "vnC", b: "tonkin" },
  { a: "scsC", b: "scsN" }, { a: "scsN", b: "prd" }, { a: "scsC", b: "phW" }, { a: "scsN", b: "phW" }, { a: "scsS", b: "balabac" },
  { a: "balabac", b: "sulu" },
  // Taiwan Strait / East China Sea / Yellow Sea / Korea
  { a: "prd", b: "twS" }, { a: "scsN", b: "twS" }, { a: "twS", b: "twM" }, { a: "twM", b: "twN" }, { a: "twN", b: "ecsS" },
  { a: "ecsS", b: "ecs" }, { a: "ecs", b: "ecsN" }, { a: "ecsN", b: "ySea" }, { a: "ySea", b: "yNorth" },
  { a: "yNorth", b: "bohaiStr", via: [[38.0, 122.5]] }, { a: "bohaiStr", b: "bohai" }, { a: "ecs", b: "kStrait" }, { a: "ecsN", b: "kStrait" },
  // Japan (south of Kyushu, Osumi Strait, Pacific coast)
  { a: "ecs", b: "jpW" }, { a: "jpW", b: "osumi" }, { a: "osumi", b: "jpSE1" }, { a: "jpSE1", b: "jpSE2" }, { a: "jpSE2", b: "kii" },
  { a: "kii", b: "jpKumano", via: [[33.0, 136.0]] }, { a: "jpKumano", b: "izu" }, { a: "izu", b: "tokyoApp", via: [[34.6, 139.55]] },
  // North Pacific → Americas
  { a: "tokyoApp", b: "npac1" }, { a: "npac1", b: "npac2" }, { a: "npac2", b: "npac3" }, { a: "npac3", b: "laOff" },
  { a: "npac3", b: "jdf", via: [[46.0, -132.0]] }, { a: "laOff", b: "bajaN", via: [[29.0, -117.3]] }, { a: "bajaN", b: "bajaS" },
  { a: "bajaS", b: "mexW" }, { a: "mexW", b: "gtmW" }, { a: "gtmW", b: "pacPanama", via: [[9.0, -87.0], [6.5, -82.0]] }, { a: "pacPanama", b: "pacColombia" },
  { a: "pacColombia", b: "pacEcuador" }, { a: "pacEcuador", b: "pacPeru", via: [[-6.0, -81.7]] }, { a: "pacPeru", b: "pacChileN" }, { a: "pacChileN", b: "pacChile" },
  // Panama Canal / Caribbean / Gulf of Mexico / US east coast
  { a: "colonN", b: "pacPanama", via: [[9.35, -79.9], [9.1, -79.7], [8.95, -79.57], [8.85, -79.52], [8.5, -79.45]], channel: true },
  { a: "colonN", b: "caribW" }, { a: "caribW", b: "caribC" }, { a: "caribC", b: "anegada" }, { a: "anegada", b: "atlC" },
  { a: "anegada", b: "atlW" }, { a: "anegada", b: "atlSE", via: [[19.0, -62.5]] }, { a: "caribW", b: "caribNW" }, { a: "caribNW", b: "yucatan" },
  { a: "yucatan", b: "gomC" }, { a: "yucatan", b: "keyWest", via: [[23.0, -84.8]] }, { a: "keyWest", b: "gomC" },
  { a: "keyWest", b: "floridaS" }, { a: "floridaS", b: "floridaN" }, { a: "floridaN", b: "usSE" }, { a: "usSE", b: "hatteras" },
  { a: "hatteras", b: "usMid" }, { a: "usMid", b: "usNY" }, { a: "usNY", b: "nsE", via: [[40.6, -69.5]] }, { a: "nsE", b: "cabot", via: [[44.5, -60.0], [46.3, -59.0]] },
  { a: "usNY", b: "atlW" }, { a: "hatteras", b: "atlW" }, { a: "nsE", b: "atlW" }, { a: "atlW", b: "atlC" }, { a: "atlC", b: "atlE" },
  // Atlantic Europe / Med entrance
  { a: "atlE", b: "gibW" }, { a: "atlE", b: "iberiaS" }, { a: "atlE", b: "canS" }, { a: "gibW", b: "gib" }, { a: "gib", b: "gibE" },
  { a: "gibW", b: "iberiaS" }, { a: "iberiaS", b: "iberiaW" }, { a: "iberiaW", b: "iberiaN" }, { a: "iberiaN", b: "biscay" },
  { a: "iberiaN", b: "ushant" }, { a: "biscay", b: "ushant" }, { a: "ushant", b: "channelW" }, { a: "channelW", b: "channelM" },
  { a: "channelM", b: "channelE" }, { a: "channelE", b: "dover" }, { a: "dover", b: "nsS" }, { a: "nsS", b: "nsC" },
  { a: "nsC", b: "germanBight" }, { a: "germanBight", b: "nsN" }, { a: "nsC", b: "nsN" }, { a: "nsN", b: "skagerrak" },
  { a: "skagerrak", b: "skagen" }, { a: "skagen", b: "kattegatN" }, { a: "kattegatN", b: "kattegatS" },
  { a: "kattegatS", b: "oresundS", via: [[56.05, 12.65], [55.6, 12.78]], channel: true }, { a: "oresundS", b: "balticSW" },
  { a: "balticSW", b: "balticS", via: [[54.75, 14.8]] }, { a: "balticS", b: "balticSE" }, { a: "balticS", b: "balticC" },
  { a: "balticSE", b: "balticC" }, { a: "balticC", b: "balticN" }, { a: "balticN", b: "gofW" }, { a: "gofW", b: "gofC" },
  // Mediterranean
  { a: "gibE", b: "medAlboran" }, { a: "medAlboran", b: "medPalos" }, { a: "medAlboran", b: "medAlgeria" }, { a: "medPalos", b: "medIbiza" },
  { a: "medIbiza", b: "medBalN" }, { a: "medBalN", b: "medLion" }, { a: "medLion", b: "medLigur" }, { a: "medLion", b: "medSardW" },
  { a: "medSardW", b: "medLigur" }, { a: "medSardW", b: "medSardS", via: [[39.2, 7.9]] }, { a: "medIbiza", b: "medAlgeria" }, { a: "medAlgeria", b: "medSardS" },
  { a: "medAlgeria", b: "medTunis" }, { a: "medSardS", b: "medTunis" }, { a: "medTunis", b: "medSicilyCh" }, { a: "medTunis", b: "medTyrrS" },
  { a: "medTyrrS", b: "medTyrrC" }, { a: "medTyrrC", b: "medLigur", via: [[42.0, 9.95], [43.0, 9.62]] },
  { a: "medSicilyCh", b: "medMaltaW" }, { a: "medMaltaW", b: "medMaltaE", via: [[36.25, 14.6]] }, { a: "medMaltaE", b: "medIonian" },
  { a: "medIonian", b: "medOtranto" }, { a: "medOtranto", b: "medAdrC" }, { a: "medAdrC", b: "medAdrN" },
  { a: "medMaltaE", b: "medCreteW" }, { a: "medMaltaE", b: "medCreteS" }, { a: "medIonian", b: "medCreteW" }, { a: "medCreteW", b: "medCreteS" },
  { a: "medCreteS", b: "medLevant" }, { a: "medLevant", b: "medPortSaid" }, { a: "medLevant", b: "medCyprusS" },
  { a: "medPortSaid", b: "medCyprusS" }, { a: "medCreteW", b: "aegSW", via: [[35.75, 23.42]] },
  { a: "aegSW", b: "aegN", via: [[36.8, 24.05], [37.07, 24.58], [37.3, 24.6], [37.62, 24.55], [38.05, 24.63], [38.6, 24.95]] },
  { a: "aegN", b: "marmara", via: [[40.02, 26.15], [40.2, 26.42], [40.4, 26.75], [40.6, 27.5]], channel: true },
  { a: "marmara", b: "blackSea", via: [[41.0, 29.0], [41.2, 29.07], [41.4, 29.15]], channel: true },
  // Cape of Good Hope / Africa
  { a: "arabS", b: "mascarene" }, { a: "mascarene", b: "agulhasE" }, { a: "agulhasE", b: "capePE" }, { a: "capePE", b: "capeS" },
  { a: "capeS", b: "capeW" }, { a: "capePE", b: "natal" }, { a: "natal", b: "mozS" }, { a: "mozS", b: "mozC", via: [[-24.3, 36.2], [-21.5, 36.3]] }, { a: "mozC", b: "mozN", via: [[-17.0, 40.0], [-15.0, 41.3]] },
  { a: "mozN", b: "eafS" }, { a: "eafS", b: "eafC" }, { a: "eafC", b: "eafN" }, { a: "eafN", b: "adenE", via: [[9.0, 52.5], [11.9, 52.0]] }, { a: "natal", b: "agulhasE" },
  { a: "capeW", b: "namibia" }, { a: "namibia", b: "angola" }, { a: "angola", b: "congo" }, { a: "congo", b: "gabon" },
  { a: "gabon", b: "bight" }, { a: "bight", b: "lagosOff" }, { a: "lagosOff", b: "ghana" }, { a: "ghana", b: "ivory", via: [[4.4, -2.1]] },
  { a: "ivory", b: "palmas" }, { a: "palmas", b: "liberia" }, { a: "liberia", b: "sierra" }, { a: "sierra", b: "bissau" },
  { a: "bissau", b: "dakar" }, { a: "dakar", b: "wafBlanc" }, { a: "wafBlanc", b: "canS" }, { a: "canS", b: "canE", via: [[27.2, -14.0]] },
  { a: "canE", b: "gibW", via: [[33.0, -10.0], [35.0, -7.0]] }, { a: "dakar", b: "atlSE" }, { a: "palmas", b: "atlSE" },
  { a: "capeW", b: "satl" }, { a: "satl", b: "brSE" }, { a: "satl", b: "plate" }, { a: "atlSE", b: "brNE" }, { a: "brNE", b: "brE" },
  { a: "brE", b: "brRio", via: [[-18.0, -37.5], [-21.5, -39.8]] }, { a: "brRio", b: "brSE" }, { a: "brSE", b: "plate", via: [[-30.0, -48.0], [-34.5, -52.0]] },
  // Australia / New Zealand
  { a: "ioC", b: "ioSE" }, { a: "ioSE", b: "leeuwin" }, { a: "leeuwin", b: "ausBight" }, { a: "ausBight", b: "otway" }, { a: "otway", b: "bass" },
  { a: "bass", b: "bassE", via: [[-39.35, 146.6], [-39.32, 147.6]] }, { a: "bassE", b: "gabo" }, { a: "gabo", b: "nswN" }, { a: "gabo", b: "tasman" },
  { a: "tasman", b: "nzWest" }, { a: "nzWest", b: "cook", via: [[-40.35, 173.6], [-40.5, 174.2]] },
  { a: "tasman", b: "nzNorth" }, { a: "nzNorth", b: "nzEast" }, { a: "nswN", b: "nzNorth" },
]

// ─── Routing ───────────────────────────────────────────────────

interface Adj { to: string; km: number; pts: LL[] }
let GRAPH: Map<string, Adj[]> | null = null

function polyKm(p: LL[]): number {
  let t = 0
  for (let i = 1; i < p.length; i++) t += havKm(p[i - 1], p[i])
  return t
}

function graph(): Map<string, Adj[]> {
  if (GRAPH) return GRAPH
  const g = new Map<string, Adj[]>()
  const add = (from: string, adj: Adj) => {
    const l = g.get(from)
    if (l) l.push(adj)
    else g.set(from, [adj])
  }
  for (const e of SEA_EDGES) {
    const pts: LL[] = [SEA_NODES[e.a], ...(e.via ?? []), SEA_NODES[e.b]]
    const km = polyKm(pts)
    add(e.a, { to: e.b, km, pts })
    add(e.b, { to: e.a, km, pts: [...pts].reverse() })
  }
  GRAPH = g
  return g
}

const PATHS = new Map<string, LL[] | null>()

/** Sea path between two network nodes as [lat, lon] points (both ends included), or null if disconnected. */
export function seaPath(from: string, to: string): LL[] | null {
  if (from === to) return [SEA_NODES[from]]
  const key = `${from}|${to}`
  if (PATHS.has(key)) return PATHS.get(key)!
  const g = graph()
  const dist = new Map<string, number>([[from, 0]])
  const prev = new Map<string, { node: string; pts: LL[] }>()
  const done = new Set<string>()
  // ~200 nodes: a linear scan for the next node is plenty fast.
  for (;;) {
    let cur: string | null = null
    let best = Infinity
    for (const [n, d] of dist) if (!done.has(n) && d < best) { best = d; cur = n }
    if (cur == null || cur === to) break
    done.add(cur)
    for (const e of g.get(cur) ?? []) {
      const nd = best + e.km
      if (nd < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, nd)
        prev.set(e.to, { node: cur, pts: e.pts })
      }
    }
  }
  if (!prev.has(to)) {
    PATHS.set(key, null)
    return null
  }
  const legs: LL[][] = []
  for (let n = to; n !== from; ) {
    const p = prev.get(n)!
    legs.push(p.pts)
    n = p.node
  }
  const out: LL[] = []
  for (const leg of legs.reverse()) out.push(...(out.length ? leg.slice(1) : leg))
  PATHS.set(key, out)
  return out
}

// Validation: every edge (except `channel` ones) and every port approach is sampled every ~5 km
// against Natural Earth 50m land (public/geo/land-50m.json) — no sample may fall on land, other
// than within a few km of the port itself. Re-run that check after editing any coordinate.
