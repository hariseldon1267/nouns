import { Server as SocketIOServer, Socket } from "socket.io"
import { onlineUsers } from "./state"
import type { PlayerEnteredGamePayload } from "./contracts/payloads"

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

  async handleSendInvite(socket: Socket, data: any): Promise<void> {
    console.log("Received send-invite event with data:", data)
    const recipientSocketId = onlineUsers.get(data.toUserId)
    console.log(`Recipient socket ID for user ${data.toUserId}: ${recipientSocketId}`)

    if (recipientSocketId) {
      const fromUser = await this.getUserDetails(data.fromUserId)
      console.log(`Retrieved fromUser details:`, fromUser)
      if (fromUser) {
        console.log(`Emitting 'receive-invite' to ${recipientSocketId} with data:`, {
          fromUserId: data.fromUserId,
          fromUserName: fromUser.userName
        })
        this.io.to(recipientSocketId).emit("receive-invite", {
          fromUserId: data.fromUserId,
          fromUserName: fromUser.userName
        })

        // Store the invite
        let invites = this.pendingInvites.get(data.toUserId) || []
        invites.push({
          fromUserId: data.fromUserId,
          fromUserName: fromUser.userName
        })
        this.pendingInvites.set(data.toUserId, invites)

        // Track sent invites
        let sentInvites = this.sentInvites.get(data.fromUserId) || []
        sentInvites.push(data.toUserId)
        this.sentInvites.set(data.fromUserId, sentInvites)
      }
    }
  }

  handleCancelInvite(socket: Socket, data: any): void {
    const { fromUserId, toUserId } = data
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

  async handleAcceptInvite(socket: Socket, data: any): Promise<void> {
    try {
      // Check if invite still exists (race condition protection)
      const pendingInvites = this.pendingInvites.get(data.toUserId) || []
      const inviteExists = pendingInvites.some((invite) => invite.fromUserId === data.fromUserId)

      if (!inviteExists) {
        console.log(`Invite from ${data.fromUserId} to ${data.toUserId} no longer exists (likely cancelled)`)
        socket.emit("accept-invite-failure", { message: "Invite was cancelled" })
        return
      }

      // Manage invites
      this.pendingInvites.delete(data.toUserId)

      // Remove from sent invites
      let sentInvites = this.sentInvites.get(data.fromUserId) || []
      sentInvites = sentInvites.filter((userId) => userId !== data.toUserId)
      if (sentInvites.length > 0) {
        this.sentInvites.set(data.fromUserId, sentInvites)
      } else {
        this.sentInvites.delete(data.fromUserId)
      }

      this.acceptedInvites.set(data.fromUserId, {
        opponentUserId: socket.id,
        opponentUserName: ""
      })

      this.acceptedInvites.set(socket.id, {
        opponentUserId: data.fromUserId,
        opponentUserName: ""
      })

      await this.createPreGame(data.fromUserId, data.toUserId)
    } catch (error) {
      console.error("Error in handleAcceptInvite:", error)
      socket.emit("accept-invite-failure", "An error occurred while processing the invite.")
    }
  }
}
