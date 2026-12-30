import { redirect } from "next/navigation"
import { getSessionUser } from "@/lib/auth/session"
import { RateSheetList } from "@/components/rate-pdf/RateSheetList"

export default async function RatePdfPage() {
  if (!(await getSessionUser())) redirect("/login")
  return <RateSheetList />
}
