import { io, Socket } from "socket.io-client"

import { getAccessToken, getGuestToken, refresh } from "@/api/client"
import { baseUrl } from "@/config"
import { getGuestData } from "@/lib/guestStorage"

// The function-form `auth` callback runs on every (re)connect: registered users
// send their access token (refreshing it when there is none), guests send a
// freshly minted guest token. The server verifies the token in a handshake
// middleware, refuses the connection without a valid one, and acts as the
// verified user whatever ids an event carries. SocketProvider retries a refused
// handshake (see onConnectError there).
export function createSocket(isGuest: boolean): Socket {
  return io(baseUrl, {
    auth: async (cb: (data: { token: string | null }) => void) => {
      if (isGuest) {
        const guestData = await getGuestData()
        const token = guestData ? await getGuestToken(guestData.guestId) : null
        cb({ token })
      } else {
        let token = getAccessToken()
        if (!token) {
          token = await refresh()
        }
        cb({ token })
      }
    }
  })
}
