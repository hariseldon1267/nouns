import type { Page } from "@playwright/test"

// Text that changes between runs: the players' generated names (alice_k3x9q)
// and the turn clock. support/screenshot.css gives these a fixed width and hides
// their text (and hides the online-users list); masking them as well shows in the
// baseline what was left out.
const DYNAMIC_TEXT = ["player-name", "pregame-player-name", "column-player-name", "turn-timer"]

// Options for toHaveScreenshot() on any app screen.
export function screenshotOptions(page: Page) {
  return { mask: [page.locator(DYNAMIC_TEXT.map((id) => `[data-testid="${id}"]`).join(", "))] }
}
