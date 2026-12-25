import { io, Socket } from "socket.io-client"

import { getAccessToken, refresh } from "@/api/client"
import { baseUrl } from "@/config"

// The function-form `auth` callback runs on every (re)connect and sends the
// access token (users and guests alike), refreshing it when there is none. The
// server verifies it in a handshake middleware, refuses the connection without
// a valid one, and acts as the verified user whatever ids an event carries.
// SocketProvider retries a refused handshake (see onConnectError there).
export function createSocket(): Socket {
  return io(baseUrl, {
    auth: async (cb: (data: { token: string | null }) => void) => {
      cb({ token: getAccessToken() ?? (await refresh()) })
    }
  })
}
