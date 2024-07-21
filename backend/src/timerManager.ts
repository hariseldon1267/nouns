// backend/src/TimerManager.ts

class TimerManager {
  private timers: Map<string, NodeJS.Timeout>

  constructor() {
    this.timers = new Map()
  }

  startTimer(gameId: string, duration: number, onExpire: () => void): void {
    this.clearTimer(gameId) // Clear any existing timer for this game

    const timer = setTimeout(() => {
      onExpire()
      this.clearTimer(gameId) // Clear the timer after it expires
    }, duration)

    this.timers.set(gameId, timer)
  }

  resetTimer(gameId: string, duration: number, onExpire: () => void): void {
    this.startTimer(gameId, duration, onExpire)
  }

  clearTimer(gameId: string): void {
    const timer = this.timers.get(gameId)
    if (timer) {
      clearTimeout(timer)
      this.timers.delete(gameId)
    }
  }
}

export default TimerManager
