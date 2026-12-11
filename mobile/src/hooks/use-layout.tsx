import { createContext, ReactNode, useContext, useEffect, useState } from "react"
import { useWindowDimensions } from "react-native"

// Window width at or above which screens switch to their multi-column "wide"
// layout (laptop/desktop browsers, large tablets in landscape). Below it every
// screen renders the original phone layout unchanged.
export const WIDE_BREAKPOINT = 900

// Max width of the centered app column on wide screens.
export const WIDE_MAX_WIDTH = 1200

// Max width of the centered column for screens that only have a phone layout
// (login, register, profile, admin) — they stay phone-width on desktop.
export const COMPACT_MAX_WIDTH = 460

// Web pages are pre-rendered to static HTML (Expo static output), where the
// window is 0×0 — so the server always renders the compact layout. React does not
// patch attribute/style mismatches when it hydrates a production build, so if the
// first client render already used the real (wide) width, the server's compact
// styles would stick (e.g. a 460px frame around a wide game screen). So: report
// compact until the app has hydrated, then switch to the real size. Screens that
// mount later (after navigation) get the real size straight away.
const HydratedContext = createContext(false)

export function LayoutHydrationProvider({ children }: { children: ReactNode }) {
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => setHydrated(true), [])
  return <HydratedContext.Provider value={hydrated}>{children}</HydratedContext.Provider>
}

export function useLayout() {
  const { width, height } = useWindowDimensions()
  const hydrated = useContext(HydratedContext)
  return { width, height, isWide: hydrated && width >= WIDE_BREAKPOINT }
}
