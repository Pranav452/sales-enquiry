import { notFound, redirect } from "next/navigation"
import { getSessionUser } from "@/lib/auth/session"
import { CampaignView } from "@/components/promotions/CampaignView"

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getSessionUser())) redirect("/login")
  const { id } = await params
  if (!/^\d{1,9}$/.test(id)) notFound()
  return <CampaignView id={Number(id)} />
}
