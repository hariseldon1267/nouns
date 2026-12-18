import { useCallback, useEffect, useState } from "react"
import { useLatest } from "@/hooks/use-latest"
import { Platform } from "react-native"

// Keeps a live value (the online players list) still while the user is pressing
// something rendered from it, and catches up as soon as the press ends.
//
// Why: the list changes whenever anyone comes online, leaves or starts a game.
// If that moves the rows between pointer-down and pointer-up, the pointer comes
// up over a different element and the browser sends the click to neither
// button, so the press (Invite, Accept, Cancel) silently does nothing.
//
// Wire `hold` to the buttons' onPressIn and `release` to their onPressOut. On
// web, also call `hold` on pointer-down: react-native-web reports onPressIn
// only 50ms into a press, and the list can move within those 50ms.
export function useHeldWhilePressed<T>(live: T): { shown: T; hold: () => void; release: () => void } {
  const liveRef = useLatest(live)
  const [held, setHeld] = useState<{ value: T } | null>(null)

  // Idempotent: a press can report its start twice (see the row), and the
  // list must stay as it was at the first.
  const hold = useCallback(() => setHeld((h) => h ?? { value: liveRef.current }), [liveRef])
  // Let go only after the press has been delivered: pointerup comes before
  // mouseup and click, and some browsers hit-test those afresh, so moving the
  // rows any earlier would break the very press this hold protects.
  const release = useCallback(() => {
    setTimeout(() => setHeld(null), 0)
  }, [])

  // A button can unmount mid-press (e.g. Invite turns into Accept) and then
  // never reports onPressOut; on web, any pointer-up ends the hold as well.
  useEffect(() => {
    if (!held || Platform.OS !== "web" || typeof window === "undefined") return
    window.addEventListener("pointerup", release)
    window.addEventListener("pointercancel", release)
    return () => {
      window.removeEventListener("pointerup", release)
      window.removeEventListener("pointercancel", release)
    }
  }, [held, release])

  return { shown: held ? held.value : live, hold, release }
}
