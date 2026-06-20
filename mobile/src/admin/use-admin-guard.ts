import { useRouter } from "expo-router"
import { useEffect, useState } from "react"

import { checkAdmin } from "@/admin/api"

// Guards an admin screen: verifies the current user is an admin and bounces
// non-admins back to the lobby (mirrors the per-page checkAdminStatus on web).
// Returns "checking" until resolved, then "ok" once confirmed admin.
export function useAdminGuard(): "checking" | "ok" {
  const router = useRouter()
  const [status, setStatus] = useState<"checking" | "ok">("checking")

  useEffect(() => {
    let cancelled = false
    checkAdmin().then((isAdmin) => {
      if (cancelled) return
      if (isAdmin) setStatus("ok")
      else router.replace("/")
    })
    return () => {
      cancelled = true
    }
  }, [router])

  return status
}
