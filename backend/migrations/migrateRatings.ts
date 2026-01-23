import mongoose from "mongoose"
import User from "../models/User"
import * as dotenv from "dotenv"

// Load environment variables
dotenv.config()

async function migrateRatings() {
  try {
    // Connect to MongoDB
    const mongoUri = process.env.MONGODB_URI || "mongodb://localhost:27017/mygame"
    await mongoose.connect(mongoUri, {
      useNewUrlParser: true,
      useUnifiedTopology: true
    } as mongoose.ConnectOptions)

    console.log("Connected to MongoDB")

    // Update all users that don't have a rating field
    const result = await User.updateMany(
      { rating: { $exists: false } }, // Find users without rating field
      { $set: { rating: 1000 } }      // Set rating to 1000
    )

    console.log(`Migration complete!`)
    console.log(`- Users updated: ${result.modifiedCount}`)
    console.log(`- Users matched: ${result.matchedCount}`)

    // Verify the migration
    const usersWithoutRating = await User.countDocuments({ rating: { $exists: false } })
    const usersWithRating = await User.countDocuments({ rating: { $exists: true } })

    console.log(`\nVerification:`)
    console.log(`- Users without rating: ${usersWithoutRating}`)
    console.log(`- Users with rating: ${usersWithRating}`)

  } catch (error) {
    console.error("Migration failed:", error)
    process.exit(1)
  } finally {
    await mongoose.connection.close()
    console.log("\nDatabase connection closed")
  }
}

// Run the migration
migrateRatings()
