import { takeCspViolations } from "../support/csp"
import { expect, test } from "../support/test"

// The backend's Content-Security-Policy (backend/src/securityHeaders.ts). Every
// spec already fails on a CSP violation (see support/csp.ts); this one checks
// that the policy is sent and actually stops an injected script, which is also
// the positive control for that watch.

test("The app is served with a CSP that stops an injected script", async ({ players }) => {
  const alice = await players.create("alice")

  const document = await test.step("Alice opens the lobby", async () => {
    const response = await alice.page.goto("/")
    await expect(alice.lobby.playerName).toHaveText(alice.name)
    return response!
  })

  await test.step("The page came with the security headers", async () => {
    const headers = await document.allHeaders()
    expect(headers["content-security-policy"]).toContain("script-src 'self' 'sha256-")
    expect(headers["content-security-policy"]).not.toContain("'unsafe-inline' 'sha256")
    expect(headers["x-content-type-options"]).toBe("nosniff")
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin")
  })

  await test.step("A script injected into the page does not run, and the browser reports it", async () => {
    const ran = await alice.page.evaluate(async () => {
      const script = window.document.createElement("script")
      script.textContent = "window.__injected = true"
      window.document.body.appendChild(script)
      await new Promise((resolve) => setTimeout(resolve, 100))
      return (window as unknown as { __injected?: boolean }).__injected === true
    })
    expect(ran).toBe(false)

    await expect.poll(() => takeCspViolations(alice.context).map((v) => v.directive)).toContain("script-src-elem")
  })
})
