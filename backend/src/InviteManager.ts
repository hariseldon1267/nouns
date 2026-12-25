import { Server as SocketIOServer, Socket } from "socket.io"
import { onlineUsers } from "./state"
import type { PlayerEnteredGamePayload } from "./contracts/payloads"
import { actorClaiming } from "./socketActor"

type GetUserDetailsFn = (userId: string) => Promise<{
  id: string
  userName: string
  rating: number
  country: string | null
} | null>

type CreatePreGameFn = (player1Id: string, player2Id: string) => Promise<void>

export default class InviteManager {
  private io: SocketIOServer
  private pendingInvites: Map<string, any[]> = new Map()
  private sentInvites: Map<string, string[]> = new Map()
  private acceptedInvites: Map<string, any> = new Map()
  private getUserDetails: GetUserDetailsFn
  private createPreGame: CreatePreGameFn

  constructor(io: SocketIOServer, getUserDetails: GetUserDetailsFn, createPreGame: CreatePreGameFn) {
    this.io = io
    this.getUserDetails = getUserDetails
    this.createPreGame = createPreGame
  }

  getPendingInvites(userId: string): any[] | undefined {
    return this.pendingInvites.get(userId)
  }

  getSentInvites(userId: string): string[] | undefined {
    return this.sentInvites.get(userId)
  }

  broadcastInviteCleanup(playerId: string): void {
    onlineUsers.forEach((socketId) => {
      this.io.to(socketId).emit("player-entered-game", { playerId } satisfies PlayerEnteredGamePayload)
    })
  }

  cleanupInvitesForPlayer(playerId: string): void {
    // Remove all pending invites TO this player
    this.pendingInvites.delete(playerId)

    // Remove all sent invites FROM this player
    this.sentInvites.delete(playerId)

    // Remove this player from other players' sent invites
    for (let [userId, sentInvites] of this.sentInvites.entries()) {
      const filteredInvites = sentInvites.filter((inviteUserId) => inviteUserId !== playerId)
      if (filteredInvites.length === 0) {
        this.sentInvites.delete(userId)
      } else {
        this.sentInvites.set(userId, filteredInvites)
      }
    }

    // Remove this player from other players' pending invites
    for (let [userId, pendingInvites] of this.pendingInvites.entries()) {
      const filteredInvites = pendingInvites.filter((invite) => invite.fromUserId !== playerId)
      if (filteredInvites.length === 0) {
        this.pendingInvites.delete(userId)
      } else {
        this.pendingInvites.set(userId, filteredInvites)
      }
    }
  }

  // The sender is always the socket's verified user (`fromUserId` in the
  // payload may only repeat it); `toUserId` is whoever they invite.
  async handleSendInvite(socket: Socket, data: any): Promise<void> {
    const fromUserId = actorClaiming(socket, data?.fromUserId, "send-invite")
    if (!fromUserId) return
    const toUserId = data?.toUserId
    if (typeof toUserId !== "string" || toUserId === fromUserId) return
    console.log(`send-invite from ${fromUserId} to ${toUserId}`)
    const recipientSocketId = onlineUsers.get(toUserId)

    if (recipientSocketId) {
      const fromUser = await this.getUserDetails(fromUserId)
      if (fromUser) {
        this.io.to(recipientSocketId).emit("receive-invite", {
          fromUserId,
          fromUserName: fromUser.userName
        })

        // Store the invite
        let invites = this.pendingInvites.get(toUserId) || []
        invites.push({
          fromUserId,
          fromUserName: fromUser.userName
        })
        this.pendingInvites.set(toUserId, invites)

        // Track sent invites
        let sentInvites = this.sentInvites.get(fromUserId) || []
        sentInvites.push(toUserId)
        this.sentInvites.set(fromUserId, sentInvites)
      }
    }
  }

  // Only the sender can cancel their invite.
  handleCancelInvite(socket: Socket, data: any): void {
    const fromUserId = actorClaiming(socket, data?.fromUserId, "cancel-invite")
    if (!fromUserId) return
    const toUserId = data?.toUserId
    if (typeof toUserId !== "string") return
    console.log(`Cancel invite from ${fromUserId} to ${toUserId}`)

    const pendingInvites = this.pendingInvites.get(toUserId)
    if (pendingInvites) {
      const filteredInvites = pendingInvites.filter((invite) => invite.fromUserId !== fromUserId)
      if (filteredInvites.length > 0) {
        this.pendingInvites.set(toUserId, filteredInvites)
      } else {
        this.pendingInvites.delete(toUserId)
      }
    }

    const sentInvites = this.sentInvites.get(fromUserId)
    if (sentInvites) {
      const filteredSentInvites = sentInvites.filter((userId) => userId !== toUserId)
      if (filteredSentInvites.length > 0) {
        this.sentInvites.set(fromUserId, filteredSentInvites)
      } else {
        this.sentInvites.delete(fromUserId)
      }
    }

    const recipientSocketId = onlineUsers.get(toUserId)
    if (recipientSocketId) {
      this.io.to(recipientSocketId).emit("invite-cancelled", { fromUserId })
    }

    console.log(`Invite from ${fromUserId} to ${toUserId} cancelled successfully`)
  }

  // Only the invite's recipient can accept it: the recipient is the socket's
  // verified user (`toUserId` in the payload may only repeat it), `fromUserId`
  // names the invite.
  async handleAcceptInvite(socket: Socket, data: any): Promise<void> {
    const toUserId = actorClaiming(socket, data?.toUserId, "accept-invite")
    if (!toUserId) {
      socket.emit("accept-invite-failure", { message: "Not your invite" })
      return
    }
    const fromUserId = data?.fromUserId
    try {
      // Check if invite still exists (race condition protection)
      const pendingInvites = this.pendingInvites.get(toUserId) || []
      const inviteExists = pendingInvites.some((invite) => invite.fromUserId === fromUserId)

      if (!inviteExists) {
        console.log(`Invite from ${fromUserId} to ${toUserId} no longer exists (likely cancelled)`)
        socket.emit("accept-invite-failure", { message: "Invite was cancelled" })
        return
      }

      // Manage invites
      this.pendingInvites.delete(toUserId)

      // Remove from sent invites
      let sentInvites = this.sentInvites.get(fromUserId) || []
      sentInvites = sentInvites.filter((userId) => userId !== toUserId)
      if (sentInvites.length > 0) {
        this.sentInvites.set(fromUserId, sentInvites)
      } else {
        this.sentInvites.delete(fromUserId)
      }

      this.acceptedInvites.set(fromUserId, {
        opponentUserId: socket.id,
        opponentUserName: ""
      })

      this.acceptedInvites.set(socket.id, {
        opponentUserId: fromUserId,
        opponentUserName: ""
      })

      await this.createPreGame(fromUserId, toUserId)
    } catch (error) {
      console.error("Error in handleAcceptInvite:", error)
      socket.emit("accept-invite-failure", "An error occurred while processing the invite.")
    }
  }
}
