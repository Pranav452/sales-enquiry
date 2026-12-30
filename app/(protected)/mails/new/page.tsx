import { redirect } from "next/navigation"
import { getSessionUser } from "@/lib/auth/session"
import { MailComposer } from "@/components/mails/MailComposer"

export default async function NewMailPage() {
  if (!(await getSessionUser())) redirect("/login")
  return <MailComposer />
}
