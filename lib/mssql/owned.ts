import sql from "mssql"
import type { AuthContext } from "@/lib/api-auth"
import { friendlyDbError } from "@/lib/mssql/client"

/** Database error as a message and HTTP status for the user. */
export function apiDbError(err: unknown): { error: string; status: number } {
  const msg = err instanceof Error ? err.message : String(err)
  const missing = msg.match(/Invalid object name '[^']*(TBL_PROMO_SHEETS|TBL_MAIL)/i)
  if (missing) {
    const script = /MAIL/i.test(missing[1]) ? "mails-schema.sql" : "rate-pdf-schema.sql"
    return { error: `Not set up yet: run scripts/${script} on this company's database.`, status: 503 }
  }
  console.error("[db]", msg)
  return { error: friendlyDbError(err), status: 500 }
}

/** Admins see everything; others see what they created. Binds @uid when needed. */
export function ownerWhere(r: sql.Request, auth: AuthContext, alias: string): string {
  if (auth.role === "admin") return "1 = 1"
  r.input("uid", sql.VarChar(100), auth.userId)
  return `${alias}.CREATED_BY = @uid`
}

export function parseId(v: string): number | null {
  return /^\d{1,9}$/.test(v) ? Number(v) : null
}
