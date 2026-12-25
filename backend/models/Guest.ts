import mongoose, { Schema } from "mongoose"

// A guest: a one-time player. The server picks the id (`guest-<uuid>`) and owns
// the stats; the record ends with the guest (logout, sign-up), or, when the
// browser just closed, by the TTL index a day after the guest was last seen.
// Stored so a deploy or restart doesn't end guests (handoff 18).
export interface IGuest {
  _id: string
  rating: number
  wins: number
  losses: number
  draws: number
  country: string | null
  expiresAt: Date
}

const guestSchema = new Schema<IGuest>({
  _id: { type: String, required: true },
  rating: { type: Number, default: 1000 },
  wins: { type: Number, default: 0 },
  losses: { type: Number, default: 0 },
  draws: { type: Number, default: 0 },
  country: { type: String, default: null },
  expiresAt: { type: Date, required: true }
})

// TTL index: Mongo removes a guest once expiresAt passes. GuestManager keeps
// pushing it forward while the guest is around, so it never ends a guest who
// is still playing.
guestSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

const Guest = mongoose.model<IGuest>("Guest", guestSchema)

export default Guest
