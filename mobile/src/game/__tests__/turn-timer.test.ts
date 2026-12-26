import { describe, expect, it } from "@jest/globals"

import { CRITICAL_AT, TURN_SECONDS, WARNING_AT, boardGlowStrength, timeLeftFraction, timerUrgency } from "@/game/turn-timer"

describe("timerUrgency", () => {
  it.each([
    [TURN_SECONDS, "calm"],
    [WARNING_AT + 1, "calm"],
    [WARNING_AT, "warning"],
    [CRITICAL_AT + 1, "warning"],
    [CRITICAL_AT, "critical"],
    [1, "critical"],
    [0, "critical"]
  ] as const)("%i seconds left is %s", (seconds, urgency) => {
    expect(timerUrgency(seconds)).toBe(urgency)
  })
})

describe("timeLeftFraction", () => {
  it("is the share of the turn left", () => {
    expect(timeLeftFraction(TURN_SECONDS)).toBe(1)
    expect(timeLeftFraction(TURN_SECONDS / 2)).toBe(0.5)
    expect(timeLeftFraction(0)).toBe(0)
  })

  it("stays between 0 and 1", () => {
    expect(timeLeftFraction(TURN_SECONDS + 5)).toBe(1)
    expect(timeLeftFraction(-1)).toBe(0)
  })
})

describe("boardGlowStrength", () => {
  it("is off until the clock turns red", () => {
    expect(boardGlowStrength(TURN_SECONDS)).toBe(0)
    expect(boardGlowStrength(CRITICAL_AT + 1)).toBe(0)
  })

  it("starts at half strength and grows to full at the last second", () => {
    expect(boardGlowStrength(CRITICAL_AT)).toBe(0.5)
    expect(boardGlowStrength(5)).toBeGreaterThan(boardGlowStrength(6))
    expect(boardGlowStrength(1)).toBe(1)
    expect(boardGlowStrength(0)).toBe(1)
  })
})
