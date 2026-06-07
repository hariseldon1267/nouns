import { io, Socket } from "socket.io-client"

import { getAccessToken, getGuestToken, refresh } from "@/api/client"
import { baseUrl } from "@/config"
import { getGuestData } from "@/lib/guestStorage"

// Mirror of the web socket setup in frontend/pages/index.tsx. The function-form
// `auth` callback runs on every (re)connect so the token is always fresh:
// registered users send their access token (refreshing it if expired), guests
// send a freshly minted guest token. The server verifies the token in a
// handshake middleware and treats the verified id as authoritative.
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
