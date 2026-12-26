import fs from "fs"
import path from "path"

/**
 * Picks a definition for a game word straight from the WordNet database files.
 *
 * Why not `wordnet.lookup` (the npm package): it reads only the FIRST synset of
 * each index line, and for many words that first sense is a proper noun
 * ("gore" → Al Gore, "polo" → Marco Polo). The game's word list holds generic
 * nouns (lowercase lemmas, see parseDBScript/parse_wordnet.py), so the right
 * sense is the first one, in WordNet's frequency order, in which the word is
 * spelled exactly in lowercase. A synset whose lemma is capitalised ("Gore",
 * "Polo") is a name.
 */

const DB_DIR = path.join(path.dirname(require.resolve("wordnet/package.json")), "db")

// Nouns first: every game word is a noun; the others are only a fallback.
const POS_ORDER = ["noun", "verb", "adj", "adv"] as const
type Pos = (typeof POS_ORDER)[number]

interface Synset {
  words: string[]
  gloss: string
}

interface PosData {
  index: Map<string, number[]>
  data: Buffer
}

function loadIndex(pos: Pos): Map<string, number[]> {
  const index = new Map<string, number[]>()
  const lines = fs.readFileSync(path.join(DB_DIR, `index.${pos}`), "utf8").split("\n")
  for (const line of lines) {
    if (!line || line.startsWith(" ")) continue // licence header lines start with spaces
    // lemma pos synset_cnt p_cnt [ptr_symbol...] sense_cnt tagsense_cnt synset_offset [synset_offset...]
    const parts = line.trim().split(" ")
    const synsetCount = Number(parts[2])
    const offsets = parts.slice(parts.length - synsetCount).map(Number)
    index.set(parts[0], offsets)
  }
  return index
}

function readSynset(data: Buffer, offset: number): Synset {
  const end = data.indexOf(0x0a, offset)
  const line = data.toString("utf8", offset, end === -1 ? undefined : end)
  // synset_offset lex_filenum ss_type w_cnt word lex_id [word lex_id...] p_cnt [ptr...] | gloss
  const [meta, ...glossParts] = line.split("|")
  const fields = meta.split(" ")
  const wordCount = parseInt(fields[3], 16)
  const words: string[] = []
  for (let i = 0; i < wordCount; i++) {
    // Adjectives can carry a marker like "(a)"; strip it.
    words.push(fields[4 + i * 2].replace(/\(.*\)$/, ""))
  }
  return { words, gloss: glossParts.join("|").trim() }
}

let loaded: Map<Pos, PosData> | null = null

function load(): Map<Pos, PosData> {
  if (!loaded) {
    loaded = new Map()
    for (const pos of POS_ORDER) {
      loaded.set(pos, {
        index: loadIndex(pos),
        data: fs.readFileSync(path.join(DB_DIR, `data.${pos}`))
      })
    }
  }
  return loaded
}

/** The best definition for `word`, or "" when WordNet doesn't know it. */
export function definitionOf(word: string): string {
  const key = word.toLowerCase()
  const db = load()
  let firstAny = ""

  for (const pos of POS_ORDER) {
    const { index, data } = db.get(pos)!
    for (const offset of index.get(key) ?? []) {
      const synset = readSynset(data, offset)
      if (synset.words.includes(key)) return synset.gloss
      if (!firstAny) firstAny = synset.gloss
    }
  }

  // Only proper-noun senses: better than nothing.
  return firstAny
}
