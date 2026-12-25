import { useEffect, useState } from "react"
import type { Socket } from "socket.io-client"
import type { PlayerEnteredGamePayload } from "@contracts/payloads"

// Lobby invite + matchmaking logic, ported from the handlers in
// frontend/pages/index.tsx. Owns the per-user invite state and the matchmaking
// flag; emits the same events with the same payload shapes the backend expects.
// The `pre-game` event itself is owned by GameProvider (which drives navigation
// to the game screen); here it only clears the local "searching" flag.
export function useLobby(socket: Socket | null, currentUserId: string | null) {
  const [waitingForResponse, setWaitingForResponse] = useState<Record<string, boolean>>({})
  const [receivedInvites, setReceivedInvites] = useState<Record<string, boolean>>({})
  const [isSearching, setIsSearching] = useState(false)

  useEffect(() => {
    if (!socket) return

    const onReceiveInvite = (data: { fromUserId: string }) =>
      setReceivedInvites((p) => ({ ...p, [data.fromUserId]: true }))

    const onInviteCancelled = (data: { fromUserId: string }) =>
      setReceivedInvites((p) => ({ ...p, [data.fromUserId]: false }))

    // An accept can fail if the invite was already cancelled — clear them all.
    const onAcceptInviteFailure = () => setReceivedInvites({})

    const onSentInvites = (data: { sentInviteUserIds?: string[] }) => {
      const next: Record<string, boolean> = {}
      ;(data.sentInviteUserIds ?? []).forEach((id) => {
        next[id] = true
      })
      setWaitingForResponse(next)
    }

    // Once a player enters a game, drop any pending invite state for them.
    const onPlayerEnteredGame = (data: PlayerEnteredGamePayload) => {
      setWaitingForResponse((p) => {
        const n = { ...p }
        delete n[data.playerId]
        return n
      })
      setReceivedInvites((p) => {
        const n = { ...p }
        delete n[data.playerId]
        return n
      })
    }

    const onSearching = () => setIsSearching(true)
    const onFindMatchCancelled = () => setIsSearching(false)

    const onPreGame = () => setIsSearching(false)

    // On every (re)connect, forget invites and the search: the server re-sends
    // what it still knows right after `user-connected` (receive-invite,
    // sent-invites, searching-for-match). After a server restart it knows
    // nothing (invites and the queue live in its memory only), and the app
    // must not keep showing an invite or a search that no longer exists.
    const onConnect = () => {
      setWaitingForResponse({})
      setReceivedInvites({})
      setIsSearching(false)
    }

    socket.on("connect", onConnect)
    socket.on("receive-invite", onReceiveInvite)
    socket.on("invite-cancelled", onInviteCancelled)
    socket.on("accept-invite-failure", onAcceptInviteFailure)
    socket.on("sent-invites", onSentInvites)
    socket.on("player-entered-game", onPlayerEnteredGame)
    socket.on("searching-for-match", onSearching)
    socket.on("find-match-cancelled", onFindMatchCancelled)
    socket.on("pre-game", onPreGame)

    return () => {
      socket.off("connect", onConnect)
      socket.off("receive-invite", onReceiveInvite)
      socket.off("invite-cancelled", onInviteCancelled)
      socket.off("accept-invite-failure", onAcceptInviteFailure)
      socket.off("sent-invites", onSentInvites)
      socket.off("player-entered-game", onPlayerEnteredGame)
      socket.off("searching-for-match", onSearching)
      socket.off("find-match-cancelled", onFindMatchCancelled)
      socket.off("pre-game", onPreGame)
    }
  }, [socket, currentUserId])

  const invite = (userId: string) => {
    if (!socket || !currentUserId) return
    setWaitingForResponse((p) => ({ ...p, [userId]: true }))
    socket.emit("send-invite", { toUserId: userId, fromUserId: currentUserId })
  }

  const acceptInvite = (userId: string) => {
    if (!socket || !currentUserId) return
    socket.emit("accept-invite", { fromUserId: userId, toUserId: currentUserId })
    setWaitingForResponse((p) => ({ ...p, [userId]: false }))
    setReceivedInvites((p) => ({ ...p, [userId]: false }))
  }

  const cancelInvite = (userId: string) => {
    if (!socket || !currentUserId) return
    socket.emit("cancel-invite", { fromUserId: currentUserId, toUserId: userId })
    setWaitingForResponse((p) => ({ ...p, [userId]: false }))
  }

  const findMatch = () => {
    if (!socket || !currentUserId) return
    socket.emit("find-match", { userId: currentUserId })
    setIsSearching(true)
  }

  const cancelFindMatch = () => {
    if (!socket || !currentUserId) return
    socket.emit("cancel-find-match", { userId: currentUserId })
    setIsSearching(false)
  }

  return {
    waitingForResponse,
    receivedInvites,
    isSearching,
    invite,
    acceptInvite,
    cancelInvite,
    findMatch,
    cancelFindMatch
  }
}
