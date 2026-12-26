// Chat helpers (pure, unit-tested): the emoji picker's set, inserting at the
// cursor, and spotting emoji-only messages (shown big, as messengers do).

export const CHAT_EMOJIS = [
  "😀", "😂", "😅", "😊", "😍", "😎", "🤔", "😮",
  "😢", "😡", "😴", "🙈", "👍", "👎", "👏", "🙏",
  "💪", "🤝", "🎉", "🔥", "💯", "❤️", "🧠", "🏆"
] as const

export type Selection = { start: number; end: number }

// Puts `insert` in place of the selection (at the cursor if nothing is
// selected) and returns the new text with the cursor just after the insert.
// Without a known selection the insert goes at the end.
export function insertAtSelection(
  text: string,
  insert: string,
  selection?: Selection
): { text: string; cursor: number } {
  const start = clamp(selection?.start ?? text.length, text.length)
  const end = clamp(Math.max(selection?.end ?? start, start), text.length)
  return { text: text.slice(0, start) + insert + text.slice(end), cursor: start + insert.length }
}

function clamp(n: number, max: number): number {
  return Math.min(Math.max(n, 0), max)
}

// One emoji: a pictograph with optional variation selector and skin tone, any
// number of them joined by ZWJ (👩‍💻), or a flag (two regional indicators).
const EMOJI =
  "(?:\\p{Extended_Pictographic}\\uFE0F?[\\u{1F3FB}-\\u{1F3FF}]?(?:\\u200D\\p{Extended_Pictographic}\\uFE0F?[\\u{1F3FB}-\\u{1F3FF}]?)*|\\p{Regional_Indicator}{2})"
const EMOJI_ONLY = new RegExp(`^\\s*(?:${EMOJI}\\s*){1,3}$`, "u")

// True for a message of one to three emoji and nothing else (spaces allowed).
export function isEmojiOnly(message: string): boolean {
  return EMOJI_ONLY.test(message)
}
