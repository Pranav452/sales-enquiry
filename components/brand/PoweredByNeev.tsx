import { NEEV_BRAND } from "@/lib/constants/brand"
import { cn } from "@/lib/utils"

interface Props {
  /** "dark" for the dark top bar, "light" for light surfaces such as the login page. */
  tone?: "dark" | "light"
  className?: string
}

export function PoweredByNeev({ tone = "dark", className }: Props) {
  const isDark = tone === "dark"
  return (
    <div
      className={cn(
        "flex items-center gap-1.5 flex-shrink-0 rounded-md px-2 py-1 border",
        isDark
          ? "border-white/25 bg-white/10 text-white"
          : "border-border bg-card text-foreground",
        className
      )}
      aria-label={`${NEEV_BRAND.poweredByLabel} ${NEEV_BRAND.productName}`}
    >
      <span
        className={cn(
          "text-[10px] font-medium uppercase tracking-widest whitespace-nowrap",
          isDark ? "text-white/70" : "text-muted-foreground"
        )}
      >
        {NEEV_BRAND.poweredByLabel}
      </span>
      {NEEV_BRAND.logoPath ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={NEEV_BRAND.logoPath} alt={NEEV_BRAND.productName} className="h-4 w-auto" />
      ) : (
        <span className="text-sm font-black tracking-wider whitespace-nowrap">
          {NEEV_BRAND.productName}
        </span>
      )}
    </div>
  )
}
