import { useEffect } from "react"
import { useRouter } from "next/router"

const AdminIndex = () => {
  const router = useRouter()

  useEffect(() => {
    router.replace("/admin/users")
  }, [router])

  return (
    <div className="min-h-screen bg-gray-100 flex items-center justify-center">
      <div className="text-gray-600">Redirecting to admin panel...</div>
    </div>
  )
}

export default AdminIndex
