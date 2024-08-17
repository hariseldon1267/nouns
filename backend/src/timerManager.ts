class TimerManager {
  private timers: Map<string, NodeJS.Timeout>
  private remainingTimes: Map<string, number>

  constructor() {
    this.timers = new Map()
    this.remainingTimes = new Map()
  }

  startTimer(gameId: string, duration: number, onExpire: () => void): void {
    this.clearTimer(gameId) // Clear existing timer
    this.remainingTimes.set(gameId, duration)
    console.log(`Starting timer for game ${gameId} with duration ${duration}`)

    const timer = setInterval(() => {
      const remainingTime = this.remainingTimes.get(gameId) || 0
      // console.log(`Timer for game ${gameId}: remainingTime = ${remainingTime}`)

      if (remainingTime <= 1000) {
        clearInterval(timer)
        onExpire()
        // Here, we don't clear the timer again inside onExpire.
      } else {
        this.remainingTimes.set(gameId, remainingTime - 1000)
      }
    }, 1000)

    this.timers.set(gameId, timer as unknown as NodeJS.Timeout)
  }

  resetTimer(gameId: string, duration: number, onExpire: () => void): void {
    console.log(`Resetting timer for game ${gameId} with duration ${duration}`)
    this.clearTimer(gameId) // This clears the previous timer
    this.remainingTimes.set(gameId, duration)
    this.startTimer(gameId, duration, onExpire)
  }

  clearTimer(gameId: string): void {
    const timer = this.timers.get(gameId)
    if (timer) {
      clearInterval(timer)
      this.timers.delete(gameId)
    }
    // We will not delete the remaining time here to avoid having it set to 0 after expiry.
    console.log(`Cleared timer for game ${gameId}`)
  }

  getRemainingTime(gameId: string): number {
    const remainingTime = this.remainingTimes.get(gameId) || 0
    console.log(`Getting remaining time for game ${gameId}: ${remainingTime}`)
    return remainingTime
  }
}

export default TimerManager
