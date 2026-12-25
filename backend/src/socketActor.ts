import type { Socket } from "socket.io"
import { logger } from "./logger"

// Who is acting on a socket: the id the handshake middleware verified from the
// token (`socket.data.userId`). Payload ids (`userId`, `playerId`, `senderId`,
// `fromUserId`, ...) are typed by the client and are never trusted.
export function actorOf(socket: Pick<Socket, "data"> | undefined): string | null {
  const id = socket?.data?.userId
  return typeof id === "string" && id !== "" ? id : null
}

// The actor, when the id the payload claims is absent or is the actor's own.
// A claim for anyone else rejects the event (null): explicit, and testable.
export function actorClaiming(
  socket: Pick<Socket, "data"> | undefined,
  claimed: unknown,
  event: string
): string | null {
  const actor = actorOf(socket)
  if (!actor) {
    logger.warn(`${event}: rejected, socket has no verified user`)
    return null
  }
  if (claimed !== undefined && claimed !== null && claimed !== actor) {
    logger.warn(`${event}: rejected, payload claims another user`)
    return null
  }
  return actor
}
