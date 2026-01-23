import mongoose from "mongoose"
import User from "../models/User"

// Run this script with production MongoDB URI
// Usage: MONGODB_URI=your_production_uri npx ts-node migrations/migrateUserRolesProduction.ts

const migrateUserRoles = async () => {
  const mongoUri = process.env.MONGODB_URI

  if (!mongoUri) {
    console.error("❌ Error: MONGODB_URI environment variable is required")
    console.log("Usage: MONGODB_URI=your_production_uri npx ts-node migrateUserRolesProduction.ts")
    process.exit(1)
  }

  console.log("⚠️  WARNING: This will modify the PRODUCTION database!")
  console.log(`Connecting to: ${mongoUri.substring(0, 30)}...`)
  console.log("\nPress Ctrl+C within 5 seconds to cancel...\n")

  // Give user time to cancel
  await new Promise(resolve => setTimeout(resolve, 5000))

  try {
    await mongoose.connect(mongoUri)
    console.log("✓ Connected to MongoDB")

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

    console.log("\n=== Summary ===")
    console.log(`Total users: ${totalUsers}`)
    console.log(`Admin users: ${adminUsers}`)
    console.log(`Regular users: ${regularUsers}`)

    await mongoose.connection.close()
    console.log("\n✓ Migration complete and connection closed")
  } catch (error) {
    console.error("❌ Error during migration:", error)
    process.exit(1)
  }
}

migrateUserRoles()
