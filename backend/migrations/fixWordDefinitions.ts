import mongoose from "mongoose"
import dotenv from "dotenv"
import { definitionOf } from "./wordnetDefinitions"

dotenv.config()

const wordnet = require("wordnet")

/**
 * Re-picks every word's description with `definitionOf`, which skips proper-noun
 * senses ("gore" was "Vice President of the United States under Bill Clinton").
 * seedWordDefinitions.ts used `wordnet.lookup`, which only sees a word's first
 * sense (and truncates or drops some glosses: "state" was "the territory
 * occupied by one of the const", "person" was empty).
 *
 * Only descriptions that the old lookup produced (or empty ones) are replaced,
 * so a description someone wrote by hand stays. Safe to run again.
 *
 *   npx tsx migrations/fixWordDefinitions.ts            # dry run: counts + samples
 *   npx tsx migrations/fixWordDefinitions.ts --apply    # write the changes
 */

const APPLY = process.argv.includes("--apply")
const BATCH_SIZE = 500
const SAMPLES = 15

/** What seedWordDefinitions.ts stored for `word`. */
async function oldLookup(word: string): Promise<string> {
  try {
    const results = await wordnet.lookup(word, true)
    const nounDef = results.find((r: any) => r.meta?.synsetType === "noun")
    return (nounDef || results[0])?.glossary || ""
  } catch {
    return ""
  }
}

async function fixWordDefinitions() {
  try {
    await wordnet.init()
    await mongoose.connect(process.env.MONGODB_URI || "mongodb://localhost:27017/mygame")
    console.log(`Connected to MongoDB (${APPLY ? "applying changes" : "dry run"})`)

    const wordsCollection = mongoose.connection.collection("words")
    const words = await wordsCollection.find({}).project({ word: 1, description: 1 }).toArray()
    console.log(`Checking ${words.length} words`)

    let changed = 0
    let kept = 0
    let batch: any[] = []
    const samples: string[] = []

    for (const doc of words) {
      const definition = definitionOf(doc.word)
      if (!definition || definition === doc.description) continue
      const current = doc.description ?? ""
      if (current && current !== "Auto-generated description" && current !== (await oldLookup(doc.word))) {
        kept++
        continue
      }

      changed++
      if (samples.length < SAMPLES) {
        samples.push(`${doc.word}\n    was: ${doc.description}\n    now: ${definition}`)
      }
      batch.push({ updateOne: { filter: { _id: doc._id }, update: { $set: { description: definition } } } })

      if (APPLY && batch.length >= BATCH_SIZE) {
        await wordsCollection.bulkWrite(batch)
        batch = []
      }
    }

    if (APPLY && batch.length > 0) {
      await wordsCollection.bulkWrite(batch)
    }

    console.log(samples.join("\n"))
    console.log(`\n${kept} descriptions differ but weren't made by the old lookup: left alone`)
    console.log(`${changed} descriptions ${APPLY ? "updated" : "would change (run with --apply to write)"}`)
    await mongoose.connection.close()
  } catch (error) {
    console.error("Migration error:", error)
    process.exit(1)
  }
}

fixWordDefinitions()
