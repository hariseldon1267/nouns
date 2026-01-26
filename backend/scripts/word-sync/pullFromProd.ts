import mongoose from "mongoose"
import Word from "../../models/Word"
import dotenv from "dotenv"

dotenv.config()

// Pull words FROM production TO local
// Usage: PRODUCTION_MONGODB_URI=your_production_uri npx ts-node scripts/word-sync/pullFromProd.ts

const pullFromProd = async () => {
  const localUri = process.env.MONGODB_URI || "mongodb://localhost:27017/mygame"
  const productionUri = process.env.PRODUCTION_MONGODB_URI

  if (!productionUri) {
    console.error("❌ Error: PRODUCTION_MONGODB_URI environment variable is required")
    console.log("Usage: PRODUCTION_MONGODB_URI=your_production_uri npx ts-node scripts/word-sync/pullFromProd.ts")
    process.exit(1)
  }

  console.log("=== Word Sync: Production → Local ===\n")
  console.log(`Production DB: ${productionUri.substring(0, 50)}...`)
  console.log(`Local DB: ${localUri}\n`)

  console.log("⚠️  This will sync words from PRODUCTION to LOCAL")
  console.log("Press Ctrl+C within 5 seconds to cancel...\n")

  await new Promise(resolve => setTimeout(resolve, 5000))

  try {
    // Connect to production database first
    console.log("Connecting to PRODUCTION database...")
    await mongoose.connect(productionUri)
    const productionWords = await Word.find({}).lean()
    console.log(`✓ Fetched ${productionWords.length} words from PRODUCTION`)
    await mongoose.connection.close()

    // Connect to local database
    console.log("\nConnecting to LOCAL database...")
    await mongoose.connect(localUri)
    const localCount = await Word.countDocuments()
    console.log(`✓ Connected. Current local words: ${localCount}`)

    let inserted = 0
    let skipped = 0
    let updated = 0
    let deleted = 0

    console.log("\nSyncing words...")

    // Get all local words to check for deletions
    const localWords = await Word.find({}).lean()
    const productionWordSet = new Set(productionWords.map(w => w.word))

    // Delete words that exist locally but not in production
    for (const localWord of localWords) {
      if (!productionWordSet.has(localWord.word)) {
        await Word.deleteOne({ word: localWord.word })
        deleted++
      }
    }

    // Process production words in batches
    const batchSize = 1000
    for (let i = 0; i < productionWords.length; i += batchSize) {
      const batch = productionWords.slice(i, i + batchSize)

      for (const wordData of batch) {
        try {
          const existing = await Word.findOne({ word: wordData.word })

          if (!existing) {
            // Insert new word
            await Word.create({
              word: wordData.word,
              description: wordData.description
            })
            inserted++
          } else if (existing.description !== wordData.description) {
            // Update description if different
            await Word.updateOne(
              { word: wordData.word },
              { $set: { description: wordData.description } }
            )
            updated++
          } else {
            skipped++
          }
        } catch (error) {
          console.error(`Error syncing word "${wordData.word}":`, error)
        }
      }

      // Progress
      const progress = Math.min(i + batchSize, productionWords.length)
      process.stdout.write(`\rProgress: ${progress}/${productionWords.length}`)
    }

    console.log("\n\n=== Sync Summary ===")
    console.log(`✓ Inserted (new): ${inserted}`)
    console.log(`✓ Updated (changed): ${updated}`)
    console.log(`✗ Deleted (removed from prod): ${deleted}`)
    console.log(`⊘ Skipped (identical): ${skipped}`)
    console.log(`Total in local: ${await Word.countDocuments()}`)

    await mongoose.connection.close()
    console.log("\n✓ Sync complete!")
  } catch (error) {
    console.error("❌ Error during sync:", error)
    process.exit(1)
  }
}

pullFromProd()
