import { useLayoutEffect, useRef } from "react"

// A ref that always holds the latest `value`, for callbacks that must stay
// stable (socket listeners, key handlers, gestures) but read current state.
// Updated in a layout effect, not during render: React Compiler forbids writing
// refs while rendering, and layout effects run before any passive effect or
// event handler can read it.
export function useLatest<T>(value: T) {
  const ref = useRef(value)
  useLayoutEffect(() => {
    ref.current = value
  })
  return ref
}
