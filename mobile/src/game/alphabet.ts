// Which letters a board cell accepts, per game language. Only English exists
// today; a Kazakh game would add `kk` here with its Cyrillic letters (А Ә Б … І
// Ь Э Ю Я) and pass the game's language in. The server has its own copy of the
// English rule (`LETTER` in backend/src/moveValidation.ts): keep the two in step.
export type GameLanguage = "en"

const ALPHABETS: Record<GameLanguage, ReadonlySet<string>> = {
  en: new Set("ABCDEFGHIJKLMNOPQRSTUVWXYZ")
}

// The board letter for what was typed into a cell (its first character,
// uppercased), or null if that isn't a letter of the game's alphabet. Rejects
// look-alikes from other scripts too: a Cyrillic "С" typed on a Russian layout
// is not the Latin "C". toUpperCase, not toLocaleUpperCase: in a Turkish locale
// the latter turns "i" into "İ".
export function toBoardLetter(typed: string, language: GameLanguage = "en"): string | null {
  const first = [...typed][0]
  if (!first) return null
  const letter = first.toUpperCase()
  return ALPHABETS[language].has(letter) ? letter : null
}

// Why a typed character can't go on the board, for the player: null when it
// can (or nothing was typed). A letter of another script most likely means the
// keyboard is on another layout (a Cyrillic "С" looks just like "C").
export function letterRejection(typed: string, language: GameLanguage = "en"): string | null {
  const first = [...typed][0]
  if (!first || toBoardLetter(first, language)) return null
  return /\p{L}/u.test(first) ? LAYOUT_HINT[language] : ONLY_LETTERS[language]
}

const LAYOUT_HINT: Record<GameLanguage, string> = {
  en: "Switch your keyboard to English (Latin letters)"
}

const ONLY_LETTERS: Record<GameLanguage, string> = {
  en: "Only letters A–Z can be placed"
}
