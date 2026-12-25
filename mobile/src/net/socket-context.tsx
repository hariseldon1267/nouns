import { createContext, ReactNode, useContext, useEffect, useState } from "react"
import { useLatest } from "@/hooks/use-latest"
import type { Socket } from "socket.io-client"

import { refresh } from "@/api/client"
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

// Retry delays after the server refuses the handshake: 1 s, 2 s, 4 s ... 30 s.
const RETRY_BASE_MS = 1000
const RETRY_MAX_MS = 30_000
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
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let retries = 0
    let closed = false
    // The socket is an external connection owned by this effect (it is closed
    // in the cleanup), so it can only be created here, not during render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSocket(s)

    const onConnect = () => {
      retries = 0
      setConnected(true)
      // The server uses the verified handshake id; the id here is ignored.
      if (isGuest) {
        s.emit("user-connected", { userId: currentUserId, rating: ratingRef.current })
      } else {
        s.emit("user-connected", currentUserId)
      }
    }
    const onDisconnect = () => setConnected(false)
    // The server refuses a handshake without a valid token: an access token that
    // expired while the app was offline, or a guest/refresh fetch that failed.
    // Socket.io does not retry those by itself (`s.active` is false), so retry
    // with backoff, refreshing the access token first. A network error leaves
    // `s.active` true and Socket.io reconnects on its own.
    const onConnectError = () => {
      if (s.active || closed) return
      const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** retries++)
      retryTimer = setTimeout(async () => {
        if (!isGuest) await refresh()
        if (!closed) s.connect()
      }, delay)
    }
    const onOnlineUsers = (data: OnlineUsersUpdatePayload) => setOnlineUsers(data.onlineUsers)

    s.on("connect", onConnect)
    s.on("disconnect", onDisconnect)
    s.on("connect_error", onConnectError)
    s.on("online-users-update", onOnlineUsers)

    return () => {
      closed = true
      clearTimeout(retryTimer)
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
