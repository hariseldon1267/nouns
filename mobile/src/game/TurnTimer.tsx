import { useEffect } from "react"
import { StyleSheet, View } from "react-native"
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming
} from "react-native-reanimated"

import { URGENCY_COLOR, timeLeftFraction, timerUrgency } from "@/game/turn-timer"

const TICK_MS = 1000

// The turn clock: whole seconds (90 … 0), white, then yellow from 30 s, then red
// from 10 s, when the number also pulses on every tick on your own turn (on the
// opponent's turn it only changes colour). A bar under it drains
// over the turn in the same colour. testID "turn-timer" is on the wrapper, so
// e2e reads the number and the visual tests mask the bar along with it.
export default function TurnTimer({ secondsLeft, pulse }: { secondsLeft: number; pulse: boolean }) {
  const urgency = timerUrgency(secondsLeft)
  const color = URGENCY_COLOR[urgency]

  const fraction = useSharedValue(timeLeftFraction(secondsLeft))
  const scale = useSharedValue(1)

  useEffect(() => {
    // Linear over one tick, so the bar moves smoothly between the numbers.
    fraction.value = withTiming(timeLeftFraction(secondsLeft), { duration: TICK_MS, easing: Easing.linear })
    if (pulse && secondsLeft > 0 && timerUrgency(secondsLeft) === "critical") {
      scale.value = withSequence(withTiming(1.3, { duration: 120 }), withTiming(1, { duration: 280 }))
    }
  }, [secondsLeft, pulse, fraction, scale])

  const numberStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
  const barStyle = useAnimatedStyle(() => ({ width: `${fraction.value * 100}%` }))

  return (
    <View testID="turn-timer" accessibilityRole="timer" style={styles.wrap}>
      <Animated.Text style={[styles.number, { color }, numberStyle]}>
        {secondsLeft}
      </Animated.Text>
      <View style={styles.track}>
        <Animated.View style={[styles.bar, { backgroundColor: color }, barStyle]} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", width: 72, gap: 4 },
  number: { fontSize: 28, fontWeight: "800", fontVariant: ["tabular-nums"] },
  track: { width: "100%", height: 4, borderRadius: 2, backgroundColor: "#374151", overflow: "hidden" },
  bar: { height: "100%", borderRadius: 2 }
})
