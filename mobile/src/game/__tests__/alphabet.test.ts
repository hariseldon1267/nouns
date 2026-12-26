import { describe, expect, it } from "@jest/globals"

import { letterRejection, toBoardLetter } from "@/game/alphabet"

describe("toBoardLetter (English)", () => {
  it("uppercases a Latin letter", () => {
    expect(toBoardLetter("c")).toBe("C")
    expect(toBoardLetter("Z")).toBe("Z")
  })

  it("takes the first character only", () => {
    expect(toBoardLetter("sx")).toBe("S")
  })

  it("uppercases i to I, whatever the locale", () => {
    expect(toBoardLetter("i")).toBe("I")
  })

  it.each([
    ["Cyrillic С (looks like C)", "С"],
    ["Cyrillic а (looks like a)", "а"],
    ["Kazakh ә", "ә"],
    ["accented é", "é"],
    ["ß (uppercases to SS)", "ß"],
    ["digit", "7"],
    ["space", " "],
    ["punctuation", "-"],
    ["emoji", "😀"],
    ["empty", ""]
  ])("rejects %s", (_name, typed) => {
    expect(toBoardLetter(typed)).toBeNull()
  })
})

describe("letterRejection (English)", () => {
  it("says nothing for a Latin letter or an empty change", () => {
    expect(letterRejection("c")).toBeNull()
    expect(letterRejection("")).toBeNull()
  })

  it.each(["С", "ж", "ә", "é", "ß"])("asks to switch the keyboard for the letter %s", (typed) => {
    expect(letterRejection(typed)).toBe("Switch your keyboard to English (Latin letters)")
  })

  it.each(["7", " ", "-", "😀"])("says only letters A–Z for %j", (typed) => {
    expect(letterRejection(typed)).toBe("Only letters A–Z can be placed")
  })
})
