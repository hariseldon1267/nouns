import mongoose from "mongoose"
import User from "../models/User"
import dotenv from "dotenv"

dotenv.config()

const migrateUserRoles = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI || "mongodb://localhost:27017/mygame")
    console.log("Connected to MongoDB")

    // Find all users without a role field
    const usersWithoutRole = await User.find({ role: { $exists: false } })

    console.log(`Found ${usersWithoutRole.length} users without a role field`)

    if (usersWithoutRole.length === 0) {
      console.log("✓ All users already have a role field. No migration needed.")
      await mongoose.connection.close()
      return
    }

    // Update all users without a role to have role: "user"
    const result = await User.updateMany(
      { role: { $exists: false } },
      { $set: { role: "user" } }
    )

    console.log(`✓ Updated ${result.modifiedCount} users with role: "user"`)

    // Verify the migration
    const usersStillWithoutRole = await User.find({ role: { $exists: false } })
    if (usersStillWithoutRole.length === 0) {
      console.log("✓ Migration successful! All users now have a role field.")
    } else {
      console.log(`⚠ Warning: ${usersStillWithoutRole.length} users still don't have a role field`)
    }

    // Show summary
    const totalUsers = await User.countDocuments()
    const adminUsers = await User.countDocuments({ role: "admin" })
    const regularUsers = await User.countDocuments({ role: "user" })

    console.log("\nSummary:")
    console.log(`  Total users: ${totalUsers}`)
    console.log(`  Admin users: ${adminUsers}`)
    console.log(`  Regular users: ${regularUsers}`)

    await mongoose.connection.close()
  } catch (error) {
    console.error("Error during migration:", error)
    process.exit(1)
  }
}

migrateUserRoles()
