import type { ReactNode } from "react"
import { useEffect } from "react"
import { StyleSheet, View } from "react-native"
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from "react-native-reanimated"

import { URGENCY_COLOR, boardGlowStrength } from "@/game/turn-timer"

// A red glow around the board in the last seconds of your own turn. It flares on
// every tick and settles in between, stronger as the clock nears 0. With the
// system's Reduce Motion on, Reanimated skips to each animation's end, so the
// glow stays steady at its resting strength instead of pulsing.
export default function BoardGlow({
  active,
  secondsLeft,
  children
}: {
  active: boolean
  secondsLeft: number
  children: ReactNode
}) {
  const strength = active ? boardGlowStrength(secondsLeft) : 0
  const opacity = useSharedValue(0)

  useEffect(() => {
    opacity.value =
      strength === 0
        ? withTiming(0, { duration: 300 })
        : withSequence(withTiming(strength, { duration: 150 }), withTiming(strength * 0.55, { duration: 700 }))
  }, [strength, secondsLeft, opacity])

  const glowStyle = useAnimatedStyle(() => ({ opacity: opacity.value }))

  return (
    <View style={styles.wrap}>
      <Animated.View testID="board-glow" style={[styles.glow, glowStyle]} />
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { alignSelf: "center" },
  glow: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    pointerEvents: "none",
    borderRadius: 4,
    boxShadow: `0 0 18px 6px ${URGENCY_COLOR.critical}`
  }
})
