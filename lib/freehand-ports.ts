// Freehand live map — coordinates for every PORT_CITIES entry (lib/constants/dropdowns.ts)
// plus common aliases, and the POL → POD sea-lane route builder.
//
// Sea ports join the lane network (lib/freehand-lanes.ts) at `node` through `via` (approach
// waypoints from the port outwards, port and node excluded). Inland cities ship through
// `gateway` (a sea port key); their leg is drawn as a straight overland segment, like the
// inland legs in the links-demo lane tables. Unknown names resolve to null: the shipment is
// listed but not drawn. Imported only by the map tab (code-split).

import { densify, seaPath, unwrap, type LL, type Pt } from "@/lib/freehand-lanes"

export interface SeaPort { lat: number; lon: number; node: string; via?: LL[]; /** land allowed this close to the port (river / archipelago approach), km */ exemptKm?: number }
export interface InlandCity { lat: number; lon: number; gateway: string }
type PortEntry = SeaPort | InlandCity

const sea = (lat: number, lon: number, node: string, via: LL[] = [], exemptKm?: number): SeaPort => ({ lat, lon, node, via, exemptKm })
const inland = (lat: number, lon: number, gateway: string): InlandCity => ({ lat, lon, gateway })

/** Keyed by normalised name (see normPort). */
export const FH_PORTS: Record<string, PortEntry> = {
  // ─── India ───────────────────────────────────────────────────
  "NHAVA SHEVA": sea(18.95, 72.95, "inMumbai", [[18.88, 72.88], [18.8, 72.7]], 12),
  "MUMBAI": sea(18.94, 72.84, "inMumbai", [[18.88, 72.88], [18.8, 72.7]], 12),
  "MUNDRA": sea(22.74, 69.7, "inKutch", [[22.6, 69.4], [22.45, 68.9]], 8),
  "KANDLA": sea(23.0, 70.22, "inKutch", [[22.85, 70.0], [22.6, 69.4], [22.45, 68.9]], 15),
  "PIPAVAV": sea(20.92, 71.51, "inMumbai", [[20.6, 71.4]], 8),
  "HAZIRA": sea(21.08, 72.63, "inMumbai", [[20.6, 72.4], [19.5, 71.9]], 8),
  "COCHIN": sea(9.97, 76.26, "inKerala", [[9.95, 76.1], [9.3, 75.8]], 8),
  "MANGALORE": sea(12.92, 74.8, "inKarnataka", [[12.9, 74.6]], 8),
  "TUTICORIN": sea(8.75, 78.2, "lkWest", [[8.6, 78.4], [7.5, 78.5]], 8),
  "CHENNAI": sea(13.1, 80.3, "bobWest", [[13.1, 80.5]], 8),
  "KATTUPALLI": sea(13.3, 80.35, "bobWest", [[13.3, 80.5]], 8),
  "KRISHNAPATNAM": sea(14.25, 80.13, "bobWest", [[14.2, 80.35]], 8),
  "VIZAG": sea(17.69, 83.3, "bobC", [[17.6, 83.5]], 8),
  "PARADIP": sea(20.26, 86.67, "bobNorth", [[20.2, 86.9]], 8),
  "HALDIA": sea(22.03, 88.06, "bobNorth", [[21.7, 88.05], [21.0, 88.2]], 40),
  "KOLKATA": sea(22.55, 88.32, "bobNorth", [[22.03, 88.06], [21.7, 88.05], [21.0, 88.2]], 110),
  "BANGALORE": inland(12.97, 77.59, "CHENNAI"),
  "DELHI": inland(28.61, 77.21, "MUNDRA"),
  "HYDERABAD": inland(17.39, 78.49, "CHENNAI"),
  "PUNE": inland(18.52, 73.86, "NHAVA SHEVA"),
  "AHMEDABAD": inland(23.02, 72.57, "MUNDRA"),
  "SURAT": inland(21.17, 72.83, "HAZIRA"),
  "JAIPUR": inland(26.91, 75.79, "MUNDRA"),
  "NAGPUR": inland(21.15, 79.09, "NHAVA SHEVA"),
  "INDORE": inland(22.72, 75.86, "NHAVA SHEVA"),
  "LUDHIANA": inland(30.9, 75.85, "MUNDRA"),
  "COIMBATORE": inland(11.02, 76.96, "COCHIN"),

  // ─── South / South-East / East Asia ──────────────────────────
  "KARACHI": sea(24.82, 66.98, "inKutch", [[24.72, 66.95], [24.2, 66.9]], 8),
  "LAHORE": inland(31.55, 74.34, "KARACHI"),
  "COLOMBO": sea(6.95, 79.84, "lkWest", [[6.95, 79.7], [6.6, 79.4]], 8),
  "CHITTAGONG": sea(22.27, 91.8, "bobNorth", [[21.9, 91.65], [21.2, 91.2], [20.5, 90.0]], 25),
  "DHAKA": inland(23.73, 90.41, "CHITTAGONG"),
  "YANGON": sea(16.77, 96.17, "andaman", [[16.3, 96.3], [15.5, 96.4], [14.0, 96.3]], 60),
  "SINGAPORE": sea(1.26, 103.84, "sgp", [], 10),
  "JOHOR": sea(1.36, 103.55, "sgW", [[1.25, 103.55]], 8),
  "PORT KLANG": sea(3.0, 101.39, "malC", [[2.95, 101.2]], 8),
  "KUALA LUMPUR": inland(3.14, 101.69, "PORT KLANG"),
  "PENANG": sea(5.41, 100.35, "malN", [[5.55, 100.3], [5.6, 100.0]], 10),
  "BELAWAN": sea(3.79, 98.69, "malN", [[3.95, 98.8]], 8),
  "BANGKOK": sea(13.7, 100.57, "gtN", [[13.4, 100.6], [12.9, 100.75]], 40),
  "LAEM CHABANG": sea(13.08, 100.88, "gtN", [[12.9, 100.75]], 8),
  "SIHANOUKVILLE": sea(10.64, 103.5, "gtC", [[10.5, 103.3]], 8),
  "PHNOM PENH": inland(11.56, 104.92, "SIHANOUKVILLE"),
  "VIENTIANE": inland(17.97, 102.6, "LAEM CHABANG"),
  "HO CHI MINH CITY": sea(10.76, 106.79, "vnS", [[10.5, 106.95], [10.25, 107.1], [9.5, 107.3]], 40),
  "HAI PHONG": sea(20.85, 106.7, "tonkin", [[20.65, 106.95], [20.0, 107.3]], 20),
  "HANOI": inland(21.03, 105.85, "HAI PHONG"),
  "DA NANG": sea(16.12, 108.22, "vnC", [[16.2, 108.2], [16.25, 108.5]], 10),
  "JAKARTA": sea(-6.1, 106.88, "javaW", [[-5.9, 106.9]], 8),
  "SURABAYA": sea(-7.2, 112.73, "javaE", [[-6.95, 112.66], [-6.7, 112.6]], 30),
  "SEMARANG": sea(-6.95, 110.42, "javaC", [[-6.7, 110.42]], 8),
  "MANILA": sea(14.58, 120.97, "phW", [[14.5, 120.8], [14.32, 120.62], [14.2, 120.35]], 25),
  "CEBU": sea(10.3, 123.9, "sulu", [[10.15, 123.78], [9.85, 123.62], [9.55, 123.45], [9.2, 123.38], [8.9, 123.3], [8.7, 122.8]], 120),
  "HONG KONG": sea(22.34, 114.12, "prd", [[22.3, 114.1], [22.18, 114.05], [22.05, 114.1]], 20),
  "SHENZHEN": sea(22.57, 114.28, "prd", [[22.5, 114.35], [22.3, 114.45]], 15),
  "GUANGZHOU": sea(22.75, 113.62, "prd", [[22.45, 113.8], [22.2, 113.85], [21.95, 114.0]], 30),
  "XIAMEN": sea(24.48, 118.07, "twM", [[24.4, 118.05], [24.25, 118.15]], 15),
  "SHANGHAI": sea(30.62, 122.07, "ecs", [[30.6, 122.4]], 15),
  "NINGBO": sea(29.93, 121.85, "ecs", [[29.95, 122.15], [29.8, 122.6]], 60),
  "QINGDAO": sea(35.98, 120.2, "ySea", [[35.9, 120.4], [35.7, 120.8]], 15),
  "TIANJIN": sea(38.97, 117.78, "bohai", [[38.95, 118.1]], 10),
  "DALIAN": sea(38.93, 121.65, "yNorth", [[38.85, 121.8], [38.6, 122.2]], 10),
  "BEIJING": inland(39.9, 116.4, "TIANJIN"),
  "WUHAN": inland(30.59, 114.3, "SHANGHAI"),
  "CHENGDU": inland(30.57, 104.07, "SHANGHAI"),
  "ULAANBAATAR": inland(47.89, 106.91, "TIANJIN"),
  "BUSAN": sea(35.1, 129.04, "kStrait", [[35.0, 129.05]], 8),
  "INCHEON": sea(37.45, 126.6, "yNorth", [[37.35, 126.45], [37.15, 126.1], [37.0, 125.6]], 50),
  "TOKYO": sea(35.62, 139.78, "tokyoApp", [[35.45, 139.8], [35.25, 139.78], [35.05, 139.73]], 10),
  "YOKOHAMA": sea(35.45, 139.66, "tokyoApp", [[35.35, 139.73], [35.25, 139.78], [35.05, 139.73]], 10),
  "NAGOYA": sea(35.03, 136.85, "jpKumano", [[34.85, 136.8], [34.6, 136.88], [34.5, 137.0], [34.2, 137.1]], 70),
  "OSAKA": sea(34.63, 135.43, "kii", [[34.45, 135.25], [34.25, 134.98], [33.8, 134.95]], 10),
  "TAIPEI": sea(25.16, 121.38, "twN", [[25.25, 121.2]], 8),
  "KEELUNG": sea(25.15, 121.74, "twN", [[25.25, 121.78], [25.45, 121.55]], 8),
  "KAOHSIUNG": sea(22.6, 120.28, "twS", [[22.55, 120.15]], 8),
  "TAICHUNG": sea(24.29, 120.5, "twM", [[24.3, 120.3]], 8),

  // ─── Middle East ─────────────────────────────────────────────
  "DUBAI": sea(25.27, 55.27, "gulfE", [[25.45, 55.2]], 8),
  "JEBEL ALI": sea(25.01, 55.06, "gulfE", [[25.2, 54.95]], 8),
  "SHARJAH": sea(25.36, 55.38, "gulfE", [[25.5, 55.35]], 8),
  "ABU DHABI": sea(24.81, 54.65, "gulfE", [[25.0, 54.6], [25.6, 55.0]], 15),
  "MUSCAT": sea(23.63, 58.57, "omanGulf", [[23.75, 58.65]], 8),
  "SOHAR": sea(24.5, 56.62, "omanGulf", [[24.55, 56.85]], 8),
  "SALALAH": sea(16.95, 54.0, "arabC", [[16.8, 54.15], [16.0, 56.0]], 8),
  "JEDDAH": sea(21.48, 39.17, "redC", [[21.45, 38.95]], 8),
  "DAMMAM": sea(26.5, 50.2, "gulfC", [[26.6, 50.35], [26.8, 50.6], [26.75, 51.3]], 20),
  "RIYADH": inland(24.71, 46.68, "DAMMAM"),
  "KUWAIT CITY": sea(29.35, 47.93, "gulfN", [[29.38, 48.05], [29.25, 48.25], [29.0, 48.6]], 15),
  "DOHA": sea(25.0, 51.6, "gulfC", [[25.2, 51.85], [25.8, 52.2]], 10),
  "BAHRAIN": sea(26.19, 50.71, "gulfC", [[26.35, 50.9], [26.5, 51.5]], 10),
  "BEIRUT": sea(33.9, 35.52, "medCyprusS", [[33.95, 35.35], [33.9, 34.5]], 8),
  "ISTANBUL": sea(40.97, 28.68, "marmara", [[40.9, 28.6]], 8),
  "MERSIN": sea(36.79, 34.63, "medCyprusS", [[36.6, 34.75], [36.2, 35.1], [35.5, 35.2], [34.6, 34.8]], 10),
  "AQABA": sea(29.52, 35.0, "gubal", [[29.2, 34.93], [28.5, 34.75], [28.0, 34.46], [27.85, 34.35]], 220),
  "AMMAN": inland(31.95, 35.93, "AQABA"),
  "UMM QASR": sea(30.03, 47.95, "gulfN", [[29.85, 48.2], [29.6, 48.6]], 60),
  "BAGHDAD": inland(33.31, 44.36, "UMM QASR"),
  "BANDAR ABBAS": sea(27.1, 56.07, "hormuz", [[26.95, 56.3]], 15),
  "TEHRAN": inland(35.69, 51.39, "BANDAR ABBAS"),

  // ─── Europe ──────────────────────────────────────────────────
  "ROTTERDAM": sea(51.95, 4.14, "nsS", [[51.98, 3.9], [52.0, 3.5]], 5),
  "HAMBURG": sea(53.54, 9.97, "germanBight", [[53.6, 9.6], [53.85, 9.0], [53.95, 8.5]], 110),
  "ANTWERP": sea(51.26, 4.4, "nsS", [[51.4, 4.1], [51.42, 3.6], [51.5, 3.3]], 70),
  "BARCELONA": sea(41.35, 2.17, "medBalN", [[41.25, 2.3]], 8),
  "VALENCIA": sea(39.45, -0.32, "medIbiza", [[39.4, -0.1], [39.1, 0.3]], 8),
  "MARSEILLE": sea(43.31, 5.36, "medLion", [[43.25, 5.3], [43.15, 5.25]], 8),
  "FOS SUR MER": sea(43.42, 4.88, "medLion", [[43.28, 4.88]], 8),
  "LE HAVRE": sea(49.48, 0.1, "channelM", [[49.5, -0.05], [49.8, -0.6]], 8),
  "DUNKIRK": sea(51.05, 2.37, "dover", [[51.1, 2.2]], 8),
  "NANTES SAINT-NAZAIRE": sea(47.27, -2.2, "biscay", [[47.2, -2.45], [47.0, -3.2]], 10),
  "ROUEN": inland(49.44, 1.1, "LE HAVRE"),
  "PARIS": inland(48.86, 2.35, "LE HAVRE"),
  "LILLE": inland(50.63, 3.06, "DUNKIRK"),
  "GENOA": sea(44.4, 8.92, "medLigur", [[44.25, 8.9]], 8),
  "NAPLES": sea(40.84, 14.26, "medTyrrC", [[40.75, 14.2], [40.6, 14.1], [40.3, 13.8]], 8),
  "LA SPEZIA": sea(44.1, 9.84, "medLigur", [[43.95, 9.75]], 8),
  "PIRAEUS": sea(37.94, 23.62, "aegSW", [[37.75, 23.6], [37.45, 23.7]], 10),
  "FELIXSTOWE": sea(51.96, 1.35, "nsS", [[51.9, 1.6]], 8),
  "ALGECIRAS": sea(36.13, -5.44, "gib", [[36.05, -5.42]], 8),
  "GIOIA TAURO": sea(38.44, 15.9, "medTyrrC", [[38.48, 15.8], [38.75, 15.6], [39.2, 15.1]], 8),
  "VALLETTA": sea(35.9, 14.52, "medMaltaE", [[35.92, 14.6]], 8),
  "LISBON": sea(38.7, -9.15, "iberiaW", [[38.65, -9.3], [38.6, -9.55]], 8),
  "SINES": sea(37.95, -8.87, "iberiaS", [[37.9, -9.0]], 8),
  "KOPER": sea(45.55, 13.73, "medAdrN", [[45.5, 13.55], [45.2, 13.35]], 20),
  "CONSTANZA": sea(44.17, 28.65, "blackSea", [[44.1, 28.85]], 8),
  "SOUTHAMPTON": sea(50.9, -1.4, "channelM", [[50.8, -1.3], [50.72, -1.05], [50.6, -0.95]], 25),
  "LONDON": sea(51.5, 0.47, "nsS", [[51.5, 0.9], [51.55, 1.4]], 30),
  "AMSTERDAM": sea(52.38, 4.9, "nsC", [[52.46, 4.55], [52.5, 4.3]], 30),
  "BREMERHAVEN": sea(53.55, 8.56, "germanBight", [[53.75, 8.35], [53.95, 8.0]], 25),
  "COPENHAGEN": sea(55.7, 12.6, "oresundS", [[55.6, 12.72]], 10),
  "GOTHENBURG": sea(57.69, 11.88, "kattegatN", [[57.62, 11.7]], 10),
  "STOCKHOLM": sea(59.33, 18.07, "balticN", [[59.35, 18.4], [59.4, 19.0], [59.1, 19.6]], 70),
  "HELSINKI": sea(60.15, 24.95, "gofC", [[59.95, 24.9]], 10),
  "GDANSK": sea(54.4, 18.67, "balticSE", [[54.55, 18.75], [54.85, 18.95]], 8),
  "RIGA": sea(57.0, 24.1, "balticC", [[57.3, 23.95], [57.6, 23.0], [57.8, 22.3], [57.75, 21.4]], 30),
  "TALLINN": sea(59.45, 24.77, "gofC", [[59.6, 24.6]], 8),
  "BUDAPEST": inland(47.5, 19.04, "KOPER"),
  "VIENNA": inland(48.21, 16.37, "KOPER"),
  "WARSAW": inland(52.23, 21.01, "GDANSK"),
  "PRAGUE": inland(50.08, 14.44, "HAMBURG"),
  "ZURICH": inland(47.38, 8.54, "GENOA"),
  "MILAN": inland(45.46, 9.19, "GENOA"),
  "FRANKFURT": inland(50.11, 8.68, "ROTTERDAM"),
  "DUSSELDORF": inland(51.23, 6.78, "ROTTERDAM"),
  "MUNICH": inland(48.14, 11.58, "HAMBURG"),
  "BERLIN": inland(52.52, 13.4, "HAMBURG"),

  // ─── Americas ────────────────────────────────────────────────
  "NEW YORK": sea(40.67, -74.04, "usNY", [[40.55, -74.03], [40.47, -73.9]], 15),
  "LOS ANGELES": sea(33.73, -118.26, "laOff", [[33.6, -118.15], [33.0, -117.8]], 8),
  "LONG BEACH": sea(33.75, -118.2, "laOff", [[33.65, -118.15], [33.0, -117.8]], 8),
  "CHICAGO": inland(41.88, -87.63, "NEW YORK"),
  "MIAMI": sea(25.77, -80.17, "floridaS", [[25.76, -80.05]], 8),
  "HOUSTON": sea(29.73, -95.27, "gomC", [[29.35, -94.75], [29.0, -94.5], [28.0, -93.0]], 60),
  "SEATTLE": sea(47.6, -122.35, "jdf", [[48.0, -122.6], [48.2, -123.2], [48.35, -124.0]], 90),
  "SAVANNAH": sea(32.08, -81.09, "usSE", [[32.0, -80.8]], 30),
  "CHARLESTON": sea(32.78, -79.92, "usSE", [[32.65, -79.7]], 8),
  "BALTIMORE": sea(39.26, -76.58, "usMid", [[39.2, -76.45], [39.0, -76.4], [38.3, -76.3], [37.5, -76.1], [37.0, -76.0], [36.95, -75.8]], 25),
  "NORFOLK": sea(36.9, -76.3, "usMid", [[36.95, -76.05], [36.95, -75.8]], 20),
  "NEW ORLEANS": sea(29.95, -90.06, "gomC", [[29.5, -89.6], [28.95, -89.4], [28.5, -89.5]], 130),
  "TORONTO": inland(43.65, -79.38, "MONTREAL"),
  "MONTREAL": sea(45.5, -73.55, "cabot", [[46.05, -72.9], [46.4, -72.4], [46.75, -71.35], [47.05, -70.75], [47.6, -70.0], [47.95, -69.6], [48.2, -69.3], [48.75, -68.5], [49.3, -67.0], [49.65, -65.5], [49.45, -64.5], [48.9, -63.5], [48.0, -61.5]], 300),
  "VANCOUVER": sea(49.29, -123.1, "jdf", [[49.25, -123.3], [49.0, -123.3], [48.7, -123.25], [48.4, -123.3], [48.3, -124.0]], 120),
  "SAO PAULO": inland(-23.55, -46.63, "SANTOS"),
  "SANTOS": sea(-23.98, -46.3, "brSE", [[-24.05, -46.3]], 8),
  "RIO DE JANEIRO": sea(-22.89, -43.18, "brRio", [[-22.95, -43.15], [-23.1, -43.12]], 10),
  "BUENOS AIRES": sea(-34.6, -58.37, "plate", [[-34.7, -58.1], [-35.0, -57.3], [-35.2, -56.3]], 15),
  "MONTEVIDEO": sea(-34.9, -56.21, "plate", [[-35.0, -56.1]], 8),
  "SAN ANTONIO": sea(-33.59, -71.62, "pacChile", [[-33.6, -71.8]], 8),
  "VALPARAISO": sea(-33.03, -71.63, "pacChile", [[-33.0, -71.8]], 8),
  "SANTIAGO": inland(-33.45, -70.67, "SAN ANTONIO"),
  "CALLAO": sea(-12.05, -77.15, "pacPeru", [[-12.05, -77.35]], 10),
  "CARTAGENA": sea(10.4, -75.53, "caribW", [[10.35, -75.6], [10.6, -76.0]], 10),
  "BOGOTA": inland(4.71, -74.07, "CARTAGENA"),
  "BUENAVENTURA": sea(3.88, -77.07, "pacColombia", [[3.85, -77.3], [3.9, -77.8]], 15),
  "VERACRUZ": sea(19.2, -96.13, "gomC", [[19.3, -95.9], [21.0, -94.5]], 8),
  "MEXICO CITY": inland(19.43, -99.13, "VERACRUZ"),
  "MANZANILLO": sea(19.05, -104.32, "mexW", [[18.95, -104.45]], 8),
  "GUADALAJARA": inland(20.67, -103.35, "MANZANILLO"),
  "PANAMA CITY": sea(8.95, -79.57, "pacPanama", [[8.85, -79.52], [8.5, -79.45]], 8),
  "COLON": sea(9.36, -79.9, "colonN", [], 8),
  "LIMON": sea(10.0, -83.03, "caribW", [[10.1, -82.8]], 8),
  "SAN JOSE": inland(9.93, -84.08, "LIMON"),

  // ─── Africa ──────────────────────────────────────────────────
  "DURBAN": sea(-29.87, 31.03, "natal", [[-29.9, 31.2]], 8),
  "CAPE TOWN": sea(-33.9, 18.43, "capeW", [[-33.88, 18.3], [-34.0, 17.95]], 8),
  "PORT ELIZABETH": sea(-33.96, 25.63, "capePE", [[-34.0, 25.8]], 8),
  "JOHANNESBURG": inland(-26.2, 28.05, "DURBAN"),
  "APAPA": sea(6.44, 3.37, "lagosOff", [[6.35, 3.4], [6.1, 3.4]], 8),
  "COTONOU": sea(6.35, 2.43, "lagosOff", [[6.2, 2.45]], 8),
  "LOME": sea(6.13, 1.28, "ghana", [[6.0, 1.3]], 8),
  "ACCRA": sea(5.63, 0.0, "ghana", [[5.55, 0.02]], 8),
  "ABIDJAN": sea(5.25, -4.0, "ivory", [[5.15, -4.0]], 8),
  "DAKAR": sea(14.68, -17.43, "dakar", [[14.6, -17.4]], 8),
  "LUANDA": sea(-8.8, 13.23, "angola", [[-8.75, 13.1]], 8),
  "MOMBASA": sea(-4.06, 39.66, "eafC", [[-4.1, 39.75], [-4.3, 40.2]], 8),
  "NAIROBI": inland(-1.29, 36.82, "MOMBASA"),
  "DAR ES SALAAM": sea(-6.82, 39.29, "eafS", [[-6.85, 39.45], [-7.0, 40.0]], 8),
  "MAPUTO": sea(-25.97, 32.57, "mozS", [[-25.85, 32.8], [-25.75, 33.0]], 15),
  "BEIRA": sea(-19.83, 34.84, "mozC", [[-19.9, 35.0], [-20.0, 35.5]], 8),
  "CAIRO": inland(30.04, 31.24, "ALEXANDRIA"),
  "ALEXANDRIA": sea(31.18, 29.87, "medLevant", [[31.25, 29.8], [31.6, 29.8]], 8),
  "PORT SAID": sea(31.26, 32.3, "medPortSaid", [], 8),
  "CASABLANCA": sea(33.61, -7.61, "gibW", [[33.7, -7.7], [34.5, -7.2], [35.4, -6.6]], 8),
  "DJIBOUTI": sea(11.6, 43.14, "adenW", [[11.65, 43.3], [11.85, 43.6]], 8),
  "ADDIS ABABA": inland(9.03, 38.74, "DJIBOUTI"),

  // ─── Oceania ─────────────────────────────────────────────────
  "SYDNEY": sea(-33.97, 151.2, "gabo", [[-34.0, 151.3]], 8),
  "MELBOURNE": sea(-37.84, 144.91, "bass", [[-38.05, 144.85], [-38.3, 144.63], [-38.6, 144.6]], 10),
  "BRISBANE": sea(-27.38, 153.17, "nswN", [[-27.15, 153.2], [-26.95, 153.35], [-27.0, 153.7]], 30),
  "PERTH": sea(-32.05, 115.74, "leeuwin", [[-32.05, 115.65], [-32.2, 115.55], [-33.5, 114.7]], 10),
  "ADELAIDE": sea(-34.78, 138.48, "ausBight", [[-34.9, 138.3], [-35.3, 137.9], [-35.45, 137.0], [-35.5, 136.2]], 10),
  "AUCKLAND": sea(-36.84, 174.77, "nzEast", [[-36.8, 174.9], [-36.6, 175.0], [-36.4, 175.45], [-36.4, 175.75]], 45),
  "WELLINGTON": sea(-41.28, 174.78, "cook", [[-41.37, 174.82], [-41.45, 174.6], [-41.3, 174.35]], 10),
}

/** Other spellings → FH_PORTS key. */
const ALIASES: Record<string, string> = {
  "JNPT": "NHAVA SHEVA", "NAVA SHEVA": "NHAVA SHEVA", "NHAVASHEVA": "NHAVA SHEVA", "JAWAHARLAL NEHRU": "NHAVA SHEVA", "INNSA": "NHAVA SHEVA",
  "BOMBAY": "MUMBAI", "INBOM": "MUMBAI", "INMUN": "MUNDRA", "DEENDAYAL": "KANDLA", "INIXY": "KANDLA", "INPAV": "PIPAVAV",
  "KOCHI": "COCHIN", "INCOK": "COCHIN", "NEW MANGALORE": "MANGALORE", "INNML": "MANGALORE", "THOOTHUKUDI": "TUTICORIN", "INTUT": "TUTICORIN",
  "MADRAS": "CHENNAI", "INMAA": "CHENNAI", "ENNORE": "KATTUPALLI", "KAMARAJAR": "KATTUPALLI", "VISAKHAPATNAM": "VIZAG", "INVTZ": "VIZAG",
  "CALCUTTA": "KOLKATA", "INCCU": "KOLKATA", "BENGALURU": "BANGALORE", "NEW DELHI": "DELHI", "TUGHLAKABAD": "DELHI", "ICD TUGHLAKABAD": "DELHI",
  "CHATTOGRAM": "CHITTAGONG", "BDCGP": "CHITTAGONG", "LKCMB": "COLOMBO", "SGSIN": "SINGAPORE",
  "TANJUNG PELEPAS": "JOHOR", "PASIR GUDANG": "JOHOR", "JOHOR BAHRU": "JOHOR", "PORT KELANG": "PORT KLANG", "KLANG": "PORT KLANG", "MYPKG": "PORT KLANG",
  "LAEM CHA BANG": "LAEM CHABANG", "LEAM CHABANG": "LAEM CHABANG", "THLCH": "LAEM CHABANG", "KHKOS": "SIHANOUKVILLE",
  "HO CHI MINH": "HO CHI MINH CITY", "SAIGON": "HO CHI MINH CITY", "CAT LAI": "HO CHI MINH CITY", "CAI MEP": "HO CHI MINH CITY", "VNSGN": "HO CHI MINH CITY",
  "HAIPHONG": "HAI PHONG", "DANANG": "DA NANG", "TANJUNG PRIOK": "JAKARTA", "PRIOK": "JAKARTA", "IDJKT": "JAKARTA",
  "YANTIAN": "SHENZHEN", "SHEKOU": "SHENZHEN", "CHIWAN": "SHENZHEN", "NANSHA": "GUANGZHOU", "HUANGPU": "GUANGZHOU", "HKHKG": "HONG KONG",
  "YANGSHAN": "SHANGHAI", "WAIGAOQIAO": "SHANGHAI", "CNSHA": "SHANGHAI", "BEILUN": "NINGBO", "CNNGB": "NINGBO", "XINGANG": "TIANJIN", "CNTSN": "TIANJIN",
  "PUSAN": "BUSAN", "KRPUS": "BUSAN", "KOBE": "OSAKA", "JPTYO": "TOKYO",
  "KHALIFA": "ABU DHABI", "KHALIFA PORT": "ABU DHABI", "AEJEA": "JEBEL ALI", "KING ABDULAZIZ": "DAMMAM", "HAMAD": "DOHA", "SHUWAIKH": "KUWAIT CITY",
  "KUWAIT": "KUWAIT CITY", "AMBARLI": "ISTANBUL", "CONSTANTA": "CONSTANZA",
  "NLRTM": "ROTTERDAM", "DEHAM": "HAMBURG", "ANTWERPEN": "ANTWERP", "BEANR": "ANTWERP", "GENOVA": "GENOA", "NAPOLI": "NAPLES", "FOS": "FOS SUR MER",
  "SAINT NAZAIRE": "NANTES SAINT-NAZAIRE", "NANTES": "NANTES SAINT-NAZAIRE", "DUNKERQUE": "DUNKIRK", "LONDON GATEWAY": "LONDON", "TILBURY": "LONDON",
  "GBFXT": "FELIXSTOWE", "GBSOU": "SOUTHAMPTON", "GDYNIA": "GDANSK", "GOTEBORG": "GOTHENBURG",
  "NEWARK": "NEW YORK", "NEW YORK NEW JERSEY": "NEW YORK", "USLAX": "LOS ANGELES", "USNYC": "NEW YORK",
  "BALBOA": "PANAMA CITY", "PANAMA": "PANAMA CITY", "PUERTO LIMON": "LIMON",
  "LAGOS": "APAPA", "TIN CAN": "APAPA", "TEMA": "ACCRA",
  "FREMANTLE": "PERTH", "BOTANY": "SYDNEY", "PORT BOTANY": "SYDNEY",
}

/** "Nhava Sheva (JNPT), India" → "NHAVA SHEVA JNPT INDIA" (upper case, punctuation → space). */
export function normPort(name: string | null | undefined): string {
  return (name ?? "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim()
}

const STRIP_WORDS = new Set(["PORT", "OF", "ICD", "CFS", "HARBOUR", "HARBOR", "CITY", "TERMINAL", "SEAPORT"])
const CACHE = new Map<string, { key: string; entry: PortEntry } | null>()

function lookup(key: string): { key: string; entry: PortEntry } | null {
  const k = ALIASES[key] ?? key
  const entry = FH_PORTS[k]
  return entry ? { key: k, entry } : null
}

/** Resolve a free-text POL / POD to a known port or city, or null. */
export function resolvePort(name: string | null | undefined): { key: string; entry: PortEntry } | null {
  const raw = (name ?? "").trim()
  if (!raw) return null
  if (CACHE.has(raw)) return CACHE.get(raw)!
  let hit: { key: string; entry: PortEntry } | null = null
  // "NHAVA SHEVA, INDIA" → try the full text, then the part before the first comma / bracket.
  const parts = [raw, raw.split(/[,(/]/)[0]]
  for (const p of parts) {
    const n = normPort(p)
    if (!n) continue
    hit = lookup(n) ?? lookup(n.split(" ").filter((w) => !STRIP_WORDS.has(w)).join(" "))
    if (hit) break
    // Longest leading run of words that is a known name: "NHAVA SHEVA JNPT" → "NHAVA SHEVA".
    const words = n.split(" ")
    for (let i = words.length - 1; i >= 1 && !hit; i--) hit = lookup(words.slice(0, i).join(" "))
    if (hit) break
  }
  CACHE.set(raw, hit)
  return hit
}

const isInland = (e: PortEntry): e is InlandCity => "gateway" in e

const ROUTES = new Map<string, Pt[] | null>()

/**
 * Dense [lng, lat] sea-lane polyline from POL to POD (unwrapped across the date line), or null
 * when either end is unknown. Inland ends are joined to their gateway port by a straight leg.
 */
export function laneRoute(pol: string | null | undefined, pod: string | null | undefined): Pt[] | null {
  const a = resolvePort(pol)
  const b = resolvePort(pod)
  if (!a || !b) return null
  const key = `${a.key}|${b.key}`
  if (ROUTES.has(key)) return ROUTES.get(key)!

  const side = (r: { key: string; entry: PortEntry }) => {
    if (!isInland(r.entry)) return { city: null as LL | null, port: r.entry }
    const g = FH_PORTS[r.entry.gateway] as SeaPort
    return { city: [r.entry.lat, r.entry.lon] as LL, port: g }
  }
  const from = side(a)
  const to = side(b)

  let pts: LL[]
  if (from.port === to.port) {
    pts = [[a.entry.lat, a.entry.lon], [b.entry.lat, b.entry.lon]]
  } else {
    const mid = seaPath(from.port.node, to.port.node)
    if (!mid) {
      ROUTES.set(key, null)
      return null
    }
    pts = [
      ...(from.city ? [from.city] : []),
      [from.port.lat, from.port.lon],
      ...(from.port.via ?? []),
      ...mid,
      ...[...(to.port.via ?? [])].reverse(),
      [to.port.lat, to.port.lon],
      ...(to.city ? [to.city] : []),
    ]
  }
  const route = densify(unwrap(pts.map(([la, lo]) => [lo, la] as Pt)))
  ROUTES.set(key, route)
  return route
}
