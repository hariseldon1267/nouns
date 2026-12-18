import type { Page } from "@playwright/test"

// Window width at which the app switches to its wide (desktop) layout; mirrors
// WIDE_BREAKPOINT in mobile/src/hooks/use-layout.tsx. Below it every screen
// renders the phone layout.
export const WIDE_BREAKPOINT = 900

export function isPhoneLayout(page: Page) {
  const viewport = page.viewportSize()
  return !!viewport && viewport.width < WIDE_BREAKPOINT
}
