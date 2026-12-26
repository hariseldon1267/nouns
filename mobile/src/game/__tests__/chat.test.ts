import { describe, expect, it } from "@jest/globals"

import { CHAT_EMOJIS, insertAtSelection, isEmojiOnly } from "@/game/chat"

describe("insertAtSelection", () => {
  it("appends when the selection is unknown", () => {
    expect(insertAtSelection("gg", "🎉")).toEqual({ text: "gg🎉", cursor: 4 })
  })

  it("inserts at the cursor", () => {
    expect(insertAtSelection("good game", "👍 ", { start: 5, end: 5 })).toEqual({ text: "good 👍 game", cursor: 8 })
  })

  it("replaces the selected text", () => {
    expect(insertAtSelection("nice move", "🔥", { start: 5, end: 9 })).toEqual({ text: "nice 🔥", cursor: 7 })
  })

  it("keeps a stale selection inside the text", () => {
    expect(insertAtSelection("hi", "😀", { start: 10, end: 12 })).toEqual({ text: "hi😀", cursor: 4 })
    expect(insertAtSelection("hi", "😀", { start: 2, end: 0 })).toEqual({ text: "hi😀", cursor: 4 })
  })
})

describe("isEmojiOnly", () => {
  it.each(["👍", "😂😂😂", " 🎉 🔥 ", "❤️", "👍🏽", "👩‍💻", "🇰🇿"])("is true for %s", (msg: string) => {
    expect(isEmojiOnly(msg)).toBe(true)
  })

  it.each(["", "   ", "gg", "gg 👍", "👍👍👍👍", "1", "#"])("is false for %j", (msg: string) => {
    expect(isEmojiOnly(msg)).toBe(false)
  })

  it("counts every picker emoji as an emoji", () => {
    for (const emoji of CHAT_EMOJIS) expect(isEmojiOnly(emoji)).toBe(true)
  })
})
