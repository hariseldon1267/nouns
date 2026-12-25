import type { BrowserContext } from "@playwright/test"

// Content-Security-Policy violations seen by the pages of a browser context.
//
// The backend sends an enforcing CSP (backend/src/securityHeaders.ts). If the
// app ever needs something the policy doesn't allow (a new inline script after
// an Expo upgrade, a font from another site), the browser blocks it: the page
// may still look fine, so every spec watches for violations instead, and the
// `players` fixture fails a test whose pages saw one.
//
// The browser fires `securitypolicyviolation` on the document; an init script
// (which Playwright runs outside the page's CSP, on every navigation) forwards
// it to a binding that outlives reloads.

export interface CspViolation {
  directive: string
  blocked: string
  url: string
}

const violationsByContext = new WeakMap<BrowserContext, CspViolation[]>()

export async function watchCsp(context: BrowserContext): Promise<void> {
  const violations: CspViolation[] = []
  violationsByContext.set(context, violations)
  await context.exposeBinding("__e2eCspViolation", (_source, violation: CspViolation) => {
    violations.push(violation)
  })
  await context.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      const report = (window as unknown as { __e2eCspViolation: (v: CspViolation) => void }).__e2eCspViolation
      void report({ directive: event.effectiveDirective, blocked: event.blockedURI, url: event.documentURI })
    })
  })
}

// The violations so far. Takes them, so a test that provokes one on purpose
// (the CSP's positive control) leaves nothing for the fixture to fail on.
export function takeCspViolations(context: BrowserContext): CspViolation[] {
  const violations = violationsByContext.get(context) ?? []
  return violations.splice(0, violations.length)
}
