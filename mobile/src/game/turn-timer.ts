// How the turn clock looks for a number of seconds left: pure, unit-tested.
// The component (TurnTimer.tsx) only draws what these say.

// Must match timerDuration in backend/src/WebSocketManager.ts.
export const TURN_SECONDS = 90

// Seconds left at which the clock turns yellow, then red (and starts to pulse).
export const WARNING_AT = 30
export const CRITICAL_AT = 10

export type TimerUrgency = "calm" | "warning" | "critical"

export function timerUrgency(secondsLeft: number): TimerUrgency {
  if (secondsLeft <= CRITICAL_AT) return "critical"
  if (secondsLeft <= WARNING_AT) return "warning"
  return "calm"
}

export const URGENCY_COLOR: Record<TimerUrgency, string> = {
  calm: "#ffffff",
  warning: "#facc15",
  critical: "#ef4444"
}

// Share of the turn still left, 0..1, for the draining bar. A restored game
// can report more than a full turn for a moment; that shows as full.
export function timeLeftFraction(secondsLeft: number): number {
  return Math.min(1, Math.max(0, secondsLeft / TURN_SECONDS))
}

// How strongly the board glows on your own turn, 0..1: off above CRITICAL_AT,
// then from half strength at CRITICAL_AT up to full at 1 second left.
export function boardGlowStrength(secondsLeft: number): number {
  if (secondsLeft > CRITICAL_AT) return 0
  if (secondsLeft <= 1) return 1
  return 0.5 + (0.5 * (CRITICAL_AT - secondsLeft)) / (CRITICAL_AT - 1)
}
