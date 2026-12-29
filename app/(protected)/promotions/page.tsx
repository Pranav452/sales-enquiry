import { redirect } from "next/navigation"
import { getSessionUser } from "@/lib/auth/session"
import { PromotionsHome } from "@/components/promotions/PromotionsHome"

export default async function PromotionsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  if (!(await getSessionUser())) redirect("/login")
  return <PromotionsHome tab={(await searchParams).tab === "emails" ? "emails" : "sheets"} />
}
