import { describe, expect, it, jest } from "@jest/globals"

import { forgetLegacyGuest } from "@/lib/guestStorage"
import { deleteItem } from "@/lib/storage"

jest.mock("@/lib/storage", () => ({ deleteItem: jest.fn(async () => {}) }))

describe("forgetLegacyGuest", () => {
  it("deletes the guest blob and the logged-out flag the app kept before 2026-12", async () => {
    await forgetLegacyGuest()

    expect(
      jest
        .mocked(deleteItem)
        .mock.calls.map(([key]) => key)
        .sort()
    ).toEqual(["guestLoggedOut", "guestPlayer"])
  })
})
