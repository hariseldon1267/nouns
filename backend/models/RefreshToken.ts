import mongoose, { Document, Schema } from "mongoose"

// Refresh tokens are stored hashed (never in plaintext) so a DB leak can't be
// replayed. Each token belongs to a "family" (one login session / device):
// rotating a token issues a new one in the same family, and detecting a reused
// (already-rotated) token revokes the whole family to defeat token theft.
export interface IRefreshToken extends Document {
  tokenHash: string
  userId: string
  family: string
  expiresAt: Date
  createdAt: Date
  revokedAt?: Date
}

const refreshTokenSchema = new Schema<IRefreshToken>({
  tokenHash: {
    type: String,
    required: true,
    index: true
  },
  userId: {
    type: String,
    required: true,
    index: true
  },
  family: {
    type: String,
    required: true,
    index: true
  },
  expiresAt: {
    type: Date,
    required: true
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  revokedAt: {
    type: Date,
    default: undefined
  }
})

// TTL index: Mongo auto-removes documents once expiresAt passes.
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

const RefreshToken = mongoose.model<IRefreshToken>("RefreshToken", refreshTokenSchema)

export default RefreshToken
