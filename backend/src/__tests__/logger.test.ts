import { resolveLogLevel } from "../logger"

describe("resolveLogLevel", () => {
  it("defaults to debug outside production", () => {
    expect(resolveLogLevel({})).toBe("debug")
    expect(resolveLogLevel({ NODE_ENV: "development" })).toBe("debug")
  })

  it("defaults to info in production", () => {
    expect(resolveLogLevel({ NODE_ENV: "production" })).toBe("info")
  })

  it("honours an explicit LOG_LEVEL, case-insensitively", () => {
    expect(resolveLogLevel({ LOG_LEVEL: "warn", NODE_ENV: "production" })).toBe("warn")
    expect(resolveLogLevel({ LOG_LEVEL: "DEBUG", NODE_ENV: "production" })).toBe("debug")
    expect(resolveLogLevel({ LOG_LEVEL: "silent" })).toBe("silent")
  })

  it("ignores an unknown LOG_LEVEL", () => {
    expect(resolveLogLevel({ LOG_LEVEL: "verbose", NODE_ENV: "production" })).toBe("info")
  })
})
