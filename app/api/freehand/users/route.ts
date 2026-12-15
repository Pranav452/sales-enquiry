import { NextResponse } from "next/server"
import { getAuthContext } from "@/lib/api-auth"
import { createClient } from "@/lib/supabase/server"
import type { FhUser } from "@/lib/types/freehand"

// ─── GET /api/freehand/users ──────────────────────────────────
export async function GET() {
  const auth = await getAuthContext()
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const supabase = await createClient()
  const { data, error } = await supabase.from("user_profiles").select("id, full_name, email")
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const users: FhUser[] = (data ?? []).map((u) => ({
    id: String(u.id),
    name: (u.full_name as string | null)?.trim() || (u.email as string | null) || "Unknown",
    email: (u.email as string | null) ?? null,
  }))
  users.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
  return NextResponse.json(users)
}
