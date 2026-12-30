import { redirect } from "next/navigation"
import { getSessionUser } from "@/lib/auth/session"
import { MailLog } from "@/components/mails/MailLog"

export default async function MailsPage() {
  if (!(await getSessionUser())) redirect("/login")
  return <MailLog />
}
