// Single source of truth for the NEEV product mark shown across the app.
export const NEEV_BRAND = {
  productName: "NEEV",
  poweredByLabel: "Powered by",
  // Text wordmark for now. Set to a file under /public (e.g. "/neev-logo.svg") when a logo exists.
  logoPath: null as string | null,
} as const
