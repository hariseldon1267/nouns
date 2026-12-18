import AxeBuilder from "@axe-core/playwright"
import type { Page } from "@playwright/test"

// Axe rules switched off for the whole app, each with a comment giving the
// reason. A rule here is a known finding not fixed yet, not a false positive to
// forget about. Empty: the first run's findings (no page <title>, unlabelled
// board inputs, low-contrast blue/green buttons) were fixed in the app.
const KNOWN_ISSUES: string[] = []

// Runs axe over the page as it is now and returns the serious and critical
// violations, in a shape that reads well in a failed assertion's diff.
export async function seriousA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page }).disableRules(KNOWN_ISSUES).analyze()
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({
      rule: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.map((n) => n.target.join(" ")).slice(0, 5)
    }))
}
