import { useSyncExternalStore } from "react"

const subscribe = () => () => {}

// false while hydrating a statically rendered page (and in the static render
// itself), true afterwards and for anything that mounts later. React renders
// the server value during hydration, then re-renders with the client one, so
// the hydrated markup matches the static HTML.
export function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  )
}
