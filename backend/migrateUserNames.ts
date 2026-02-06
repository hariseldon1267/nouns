import mongoose from "mongoose"
import dotenv from "dotenv"

dotenv.config()

async function migrateUserNames() {
  try {
    await mongoose.connect(process.env.MONGODB_URI || "mongodb://localhost:27017/wordy-game")
    console.log("Connected to MongoDB")

    const usersCollection = mongoose.connection.collection("users")

    // Find all users without a userName
    const usersWithoutUserName = await usersCollection.find({ userName: { $exists: false } }).toArray()

    if (usersWithoutUserName.length === 0) {
      console.log("All users already have userNames. Nothing to migrate.")
      await mongoose.connection.close()
      return
    }

    console.log(`Found ${usersWithoutUserName.length} users without userName`)

    // Track used usernames to handle duplicates
    const usedUserNames = new Set<string>()

    // Get all existing userNames
    const existingUsers = await usersCollection.find({ userName: { $exists: true } }).toArray()
    existingUsers.forEach((u) => usedUserNames.add(u.userName))

    for (const user of usersWithoutUserName) {
      // Derive userName from email prefix, sanitized to allowed chars
      let baseName = user.email.split("@")[0].replace(/[^a-zA-Z0-9_]/g, "_")

      // Ensure minimum length
      if (baseName.length < 3) {
        baseName = baseName + "_user"
      }

      // Truncate to max length
      if (baseName.length > 20) {
        baseName = baseName.slice(0, 20)
      }

      // Handle duplicates by appending a number
      let userName = baseName
      let counter = 1
      while (usedUserNames.has(userName)) {
        const suffix = `_${counter}`
        userName = baseName.slice(0, 20 - suffix.length) + suffix
        counter++
      }

      usedUserNames.add(userName)

      await usersCollection.updateOne({ _id: user._id }, { $set: { userName } })
      console.log(`  ${user.email} -> ${userName}`)
    }

    console.log("\nMigration complete!")
    await mongoose.connection.close()
  } catch (error) {
    console.error("Migration error:", error)
    process.exit(1)
  }
}

migrateUserNames()
