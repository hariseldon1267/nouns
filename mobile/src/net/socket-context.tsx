import { createContext, ReactNode, useContext, useEffect, useState } from "react"
import { useLatest } from "@/hooks/use-latest"
import type { Socket } from "socket.io-client"

import { useAuth } from "@/auth/auth-context"
import { createSocket } from "@/net/socket"
import type { OnlineUser } from "@/types"
import type { OnlineUsersUpdatePayload } from "@contracts/payloads"

interface SocketContextValue {
  socket: Socket | null
  connected: boolean
  onlineUsers: OnlineUser[]
}

const SocketContext = createContext<SocketContextValue>({ socket: null, connected: false, onlineUsers: [] })

// Owns the single app socket so the lobby (and later the game screens) share one
// connection. Created once the user is authenticated; torn down on logout. The
// auth handshake (token) is handled inside createSocket().
export function SocketProvider({ children }: { children: ReactNode }) {
  const { ready, isAuthenticated, isGuest, currentUserId, stats } = useAuth()

  const [socket, setSocket] = useState<Socket | null>(null)
  const [connected, setConnected] = useState(false)
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([])

  // Read latest rating at connect time without making it a reconnect trigger.
  const ratingRef = useLatest(stats.rating)

  useEffect(() => {
    if (!ready || !isAuthenticated || !currentUserId) return

    const s = createSocket(isGuest)
    // The socket is an external connection owned by this effect (it is closed
    // in the cleanup), so it can only be created here, not during render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSocket(s)

    const onConnect = () => {
      setConnected(true)
      // The server trusts the verified handshake id; payload is informational.
      if (isGuest) {
        s.emit("user-connected", { userId: currentUserId, rating: ratingRef.current })
      } else {
        s.emit("user-connected", currentUserId)
      }
    }
    const onDisconnect = () => setConnected(false)
    const onOnlineUsers = (data: OnlineUsersUpdatePayload) => setOnlineUsers(data.onlineUsers)

    s.on("connect", onConnect)
    s.on("disconnect", onDisconnect)
    s.on("online-users-update", onOnlineUsers)

    return () => {
      s.off()
      s.disconnect()
      setSocket(null)
      setConnected(false)
      setOnlineUsers([])
    }
  }, [ready, isAuthenticated, isGuest, currentUserId, ratingRef])

  return <SocketContext.Provider value={{ socket, connected, onlineUsers }}>{children}</SocketContext.Provider>
}

export function useSocket(): SocketContextValue {
  return useContext(SocketContext)
}
