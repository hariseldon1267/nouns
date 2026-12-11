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

export function useLayout() {
  const { width, height } = useWindowDimensions()
  return { width, height, isWide: width >= WIDE_BREAKPOINT }
}
