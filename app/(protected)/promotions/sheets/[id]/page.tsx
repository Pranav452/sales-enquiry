import { notFound, redirect } from "next/navigation"
import { getSessionUser } from "@/lib/auth/session"
import { SheetBuilder } from "@/components/promotions/SheetBuilder"

export default async function RateSheetPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getSessionUser())) redirect("/login")
  const { id } = await params
  if (id !== "new" && !/^\d{1,9}$/.test(id)) notFound()
  return <SheetBuilder id={id === "new" ? null : Number(id)} />
}
