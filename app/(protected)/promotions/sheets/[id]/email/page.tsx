import { notFound, redirect } from "next/navigation"
import { getSessionUser } from "@/lib/auth/session"
import { EmailComposer } from "@/components/promotions/EmailComposer"

export default async function EmailRateSheetPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getSessionUser())) redirect("/login")
  const { id } = await params
  if (!/^\d{1,9}$/.test(id)) notFound()
  return <EmailComposer sheetId={Number(id)} />
}
