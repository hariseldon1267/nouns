import { serveWebEnabled, testRoutesEnabled } from "../runtimeFlags"

describe("testRoutesEnabled", () => {
  it("is off by default", () => {
    expect(testRoutesEnabled({})).toBe(false)
  })

  it("is on only when explicitly enabled", () => {
    expect(testRoutesEnabled({ ENABLE_TEST_ROUTES: "true" })).toBe(true)
    expect(testRoutesEnabled({ ENABLE_TEST_ROUTES: "1" })).toBe(false)
    expect(testRoutesEnabled({ NODE_ENV: "development" })).toBe(false)
  })

  it("can never be enabled in production", () => {
    expect(testRoutesEnabled({ ENABLE_TEST_ROUTES: "true", NODE_ENV: "production" })).toBe(false)
  })
})

describe("serveWebEnabled", () => {
  it("serves the web build in production", () => {
    expect(serveWebEnabled({ NODE_ENV: "production" })).toBe(true)
  })

  it("serves it elsewhere only when opted in", () => {
    expect(serveWebEnabled({})).toBe(false)
    expect(serveWebEnabled({ NODE_ENV: "test", SERVE_WEB: "true" })).toBe(true)
  })
})
