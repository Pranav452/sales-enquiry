import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Perf: getClaims() verifies the JWT locally (ES256 + cached JWKS) and still
  // refreshes an expired session, instead of a Supabase Auth round trip per request.
  const { data: claimsData } = await supabase.auth.getClaims()
  const user = claimsData?.claims?.sub ? { id: claimsData.claims.sub as string } : null

  const { pathname } = request.nextUrl


  // Public client-facing rate sheet pages — no login required
  if (pathname.startsWith("/r/")) {
    return supabaseResponse
  }

  // Vercel cron has no user session; the route itself requires CRON_SECRET.
  if (pathname === "/api/cron/freehand-reminders") {
    return supabaseResponse
  }

  // Not logged in — send to login (unless already there)
  if (!user && pathname !== "/login") {
    const url = request.nextUrl.clone()
    url.pathname = "/login"
    return NextResponse.redirect(url)
  }

  // Logged-in users don't need /login; redirect to home dashboard
  if (user && pathname === "/login") {
    const url = request.nextUrl.clone()
    url.pathname = "/home"
    return NextResponse.redirect(url)
  }

  // Redirect bare root to /home
  if (user && pathname === "/") {
    const url = request.nextUrl.clone()
    url.pathname = "/home"
    return NextResponse.redirect(url)
  }

  // Role-based: sales users cannot access /dashboard
  if (user && pathname.startsWith("/dashboard")) {
    const { data: profile } = await supabase
      .from("user_profiles")
      .select("role")
      .eq("id", user.id)
      .single()

    if (!profile || profile.role !== "admin") {
      const url = request.nextUrl.clone()
      url.pathname = "/enquiry"
      return NextResponse.redirect(url)
    }
  }

  return supabaseResponse
}
