import mongoose from "mongoose"
import Game from "../models/Game"
import * as dotenv from "dotenv"

dotenv.config()

// Handoff 19 replaced the unused Game stub (`word`, `player`) with the live
// game that running games are saved as. Old stub documents in `games` don't fit
// the new schema: delete them. Live games always have `expiresAt` (and the TTL
// index removes them by it), so this is safe to run before or after the
// deploy. Also builds the new indexes (TTL on expiresAt, player lookups) now
// instead of waiting for the server's start-up.
//
// Run: npx tsx migrations/dropOldGameDocuments.ts
async function dropOldGameDocuments() {
  try {
    const mongoUri = process.env.MONGODB_URI || "mongodb://localhost:27017/mygame"
    await mongoose.connect(mongoUri)
    console.log("Connected to MongoDB")

    const old = { expiresAt: { $exists: false } }
    const result = await Game.collection.deleteMany(old)
    console.log(`Deleted ${result.deletedCount} old game document(s)`)

    await Game.syncIndexes()
    console.log("Indexes:", (await Game.collection.indexes()).map((index) => index.name).join(", "))

    const left = await Game.collection.countDocuments(old)
    console.log(`Verification: ${left} old document(s) left`)
  } catch (error) {
    console.error("Migration failed:", error)
    process.exitCode = 1
  } finally {
    await mongoose.connection.close()
    console.log("Database connection closed")
  }
}

dropOldGameDocuments()
