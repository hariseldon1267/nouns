import mongoose from "mongoose"
import dotenv from "dotenv"

import { definitionOf } from "./wordnetDefinitions"

dotenv.config()

const BATCH_SIZE = 100
const PROGRESS_LOG_INTERVAL = 500

async function seedWordDefinitions() {
  try {
    await mongoose.connect(process.env.MONGODB_URI || "mongodb://localhost:27017/mygame")
    console.log("Connected to MongoDB")

    const wordsCollection = mongoose.connection.collection("words")

    const wordsToUpdate = await wordsCollection
      .find({ description: "Auto-generated description" })
      .project({ word: 1 })
      .toArray()

    if (wordsToUpdate.length === 0) {
      console.log("All words already have definitions. Nothing to update.")
      await mongoose.connection.close()
      return
    }

    console.log(`Found ${wordsToUpdate.length} words needing definitions`)

    let processed = 0
    let found = 0
    let notFound = 0
    let batch: { updateOne: { filter: { _id: any }; update: { $set: { description: string } } } }[] = []

    for (const doc of wordsToUpdate) {
      // Not wordnet.lookup: it sees only a word's first sense, often a proper noun
      // ("gore" → Al Gore). Empty when the word isn't in WordNet.
      const definition = definitionOf(doc.word)

      if (definition) {
        found++
      } else {
        notFound++
      }

      batch.push({
        updateOne: {
          filter: { _id: doc._id },
          update: { $set: { description: definition } }
        }
      })

      processed++

      if (batch.length >= BATCH_SIZE) {
        await wordsCollection.bulkWrite(batch)
        batch = []
      }

      if (processed % PROGRESS_LOG_INTERVAL === 0) {
        console.log(`Processed ${processed}/${wordsToUpdate.length} (found: ${found}, not found: ${notFound})`)
      }
    }

    if (batch.length > 0) {
      await wordsCollection.bulkWrite(batch)
    }

    console.log(`\nDone! Processed ${processed} words.`)
    console.log(`  With definitions: ${found}`)
    console.log(`  No definition (empty): ${notFound}`)
    await mongoose.connection.close()
  } catch (error) {
    console.error("Migration error:", error)
    process.exit(1)
  }
}

seedWordDefinitions()
