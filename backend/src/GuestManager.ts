export default class GuestManager {
  private guestRatings: Map<string, number> = new Map()
  private guestStats: Map<string, { wins: number; losses: number; draws: number }> = new Map()
  private guestLastActivity: Map<string, number> = new Map()
  private guestCountries: Map<string, string> = new Map()
  private cleanupInterval?: NodeJS.Timeout

  constructor() {
    this.startCleanup()
  }

  // Periodically clean up stale guest data (24 hours of inactivity)
  private startCleanup(): void {
    this.cleanupInterval = setInterval(
      () => {
        const now = Date.now()
        const staleThreshold = 24 * 60 * 60 * 1000 // 24 hours

        for (const [guestId, lastActivity] of this.guestLastActivity.entries()) {
          if (now - lastActivity > staleThreshold) {
            this.guestRatings.delete(guestId)
            this.guestStats.delete(guestId)
            this.guestLastActivity.delete(guestId)
            this.guestCountries.delete(guestId)
            console.log(`Cleaned up stale guest data for ${guestId} (inactive for >24h)`)
          }
        }
      },
      60 * 60 * 1000
    ) // Run cleanup every hour
  }

  stopCleanup(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval)
      this.cleanupInterval = undefined
    }
  }

  // Read methods
  getRating(guestId: string): number {
    return this.guestRatings.get(guestId) || 1000
  }

  getStats(guestId: string): { rating: number; wins: number; losses: number; draws: number } {
    const rating = this.guestRatings.get(guestId) || 1000
    const stats = this.guestStats.get(guestId) || { wins: 0, losses: 0, draws: 0 }
    return { rating, ...stats }
  }

  getCountry(guestId: string): string | null {
    return this.guestCountries.get(guestId) || null
  }

  // Write methods
  setRating(guestId: string, rating: number): void {
    this.guestRatings.set(guestId, rating)
  }

  setStats(guestId: string, stats: { wins: number; losses: number; draws: number }): void {
    this.guestStats.set(guestId, stats)
  }

  setCountryIfMissing(guestId: string, country: string | null): void {
    if (country && !this.guestCountries.has(guestId)) {
      this.guestCountries.set(guestId, country)
    }
  }

  updateActivity(guestId: string): void {
    this.guestLastActivity.set(guestId, Date.now())
  }

  // Cleanup
  clearData(guestId: string): void {
    this.guestRatings.delete(guestId)
    this.guestStats.delete(guestId)
    this.guestLastActivity.delete(guestId)
    this.guestCountries.delete(guestId)
    console.log(`Cleared guest data for ${guestId} after registration`)
  }
}
