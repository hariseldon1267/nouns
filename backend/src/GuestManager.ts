import { randomUUID } from "crypto"
import Guest from "../models/Guest"
import { logger } from "./logger"

export type GuestStats = { rating: number; wins: number; losses: number; draws: number }
type GuestRecord = GuestStats & { country: string | null }

// How long a guest who is no longer around is kept: the record expires this
// long after the guest was last seen (TTL index on Guest.expiresAt).
export const GUEST_GRACE_MS = 24 * 60 * 60 * 1000
const SWEEP_MS = 60 * 60 * 1000

const DEFAULT_STATS: GuestStats = { rating: 1000, wins: 0, losses: 0, draws: 0 }

// Guests are one-time players (handoff 18): the server picks their id, owns
// their stats, and keeps them in MongoDB so a deploy doesn't end them. This is
// a write-through cache over the Guest collection: callers load a guest once
// (on connect, refresh, sign-up) and then read it synchronously; every change
// is saved.
//
// Cleanup: a guest is deleted at once on logout and sign-up. Otherwise their
// record expires GUEST_GRACE_MS after they were last seen: connect, disconnect,
// refresh and results push `expiresAt` forward, and an hourly sweep pushes it
// for guests who are still connected, so a guest with the game open never
// expires however long they play.
export default class GuestManager {
  private cache: Map<string, GuestRecord> = new Map()
  private sweepInterval?: NodeJS.Timeout

  // `connectedGuestIds` lists the guests with a live socket (for the sweep).
  constructor(private connectedGuestIds: () => string[] = () => []) {
    this.sweepInterval = setInterval(() => void this.sweep(), SWEEP_MS)
  }

  stopCleanup(): void {
    if (this.sweepInterval) {
      clearInterval(this.sweepInterval)
      this.sweepInterval = undefined
    }
  }

  private static expiry(): Date {
    return new Date(Date.now() + GUEST_GRACE_MS)
  }

  // A new guest: the server picks the id. Returns it.
  async create(country: string | null): Promise<string> {
    const guestId = `guest-${randomUUID()}`
    await Guest.create({ _id: guestId, ...DEFAULT_STATS, country, expiresAt: GuestManager.expiry() })
    this.cache.set(guestId, { ...DEFAULT_STATS, country })
    logger.info(`Created guest ${guestId}`)
    return guestId
  }

  // Loads a guest into the cache (and marks them as seen). False when the guest
  // doesn't exist (never did, or ended / expired).
  async load(guestId: string): Promise<boolean> {
    if (!guestId.startsWith("guest-")) return false
    const doc = await Guest.findOneAndUpdate(
      { _id: guestId },
      { expiresAt: GuestManager.expiry() },
      { returnDocument: "after" }
    ).lean()
    if (!doc) {
      this.cache.delete(guestId)
      return false
    }
    this.cache.set(guestId, {
      rating: doc.rating ?? 1000,
      wins: doc.wins ?? 0,
      losses: doc.losses ?? 0,
      draws: doc.draws ?? 0,
      country: doc.country ?? null
    })
    return true
  }

  // Marks a known guest as seen (pushes their expiry). Best effort.
  async touch(guestId: string): Promise<void> {
    if (!guestId.startsWith("guest-")) return
    try {
      await Guest.updateOne({ _id: guestId }, { expiresAt: GuestManager.expiry() })
    } catch (error) {
      logger.error("Guest touch failed:", error)
    }
  }

  // Reads (cached guests; defaults for an unknown id, as before).
  has(guestId: string): boolean {
    return this.cache.has(guestId)
  }

  getRating(guestId: string): number {
    return this.cache.get(guestId)?.rating ?? DEFAULT_STATS.rating
  }

  getStats(guestId: string): GuestStats {
    const record = this.cache.get(guestId)
    if (!record) return { ...DEFAULT_STATS }
    const { rating, wins, losses, draws } = record
    return { rating, wins, losses, draws }
  }

  getCountry(guestId: string): string | null {
    return this.cache.get(guestId)?.country ?? null
  }

  // A finished game: the only thing that changes a guest's stats.
  async saveResult(guestId: string, stats: GuestStats): Promise<void> {
    const record = this.cache.get(guestId)
    this.cache.set(guestId, { country: record?.country ?? null, ...stats })
    await Guest.updateOne({ _id: guestId }, { ...stats, expiresAt: GuestManager.expiry() })
  }

  // The guest ended (logout, sign-up): delete them for good.
  async remove(guestId: string): Promise<void> {
    this.cache.delete(guestId)
    await Guest.deleteOne({ _id: guestId })
  }

  // Hourly: keep connected guests from expiring, and drop guests from the cache
  // that are no longer connected (their document stays until it expires; a
  // reconnect loads it again).
  async sweep(): Promise<void> {
    const connected = new Set(this.connectedGuestIds())
    for (const guestId of this.cache.keys()) {
      if (!connected.has(guestId)) this.cache.delete(guestId)
    }
    if (connected.size === 0) return
    try {
      await Guest.updateMany({ _id: { $in: [...connected] } }, { expiresAt: GuestManager.expiry() })
    } catch (error) {
      logger.error("Guest sweep failed:", error)
    }
  }
}
