import mongoose from "mongoose"
import User from "./models/User"
import dotenv from "dotenv"

dotenv.config()

const makeAdmin = async (email: string) => {
  try {
    await mongoose.connect(process.env.MONGODB_URI || "mongodb://localhost:27017/mygame")
    console.log("Connected to MongoDB")

    const user = await User.findOneAndUpdate(
      { email },
      { $set: { role: "admin" } },
      { returnDocument: "after" }
    )

    if (user) {
      console.log(`✓ User ${email} is now an admin`)
      console.log(`  Role: ${user.role}`)
    } else {
      console.log(`✗ User with email ${email} not found`)
    }

    await mongoose.connection.close()
  } catch (error) {
    console.error("Error:", error)
    process.exit(1)
  }
}

// Get email from command line argument
const email = process.argv[2]
if (!email) {
  console.log("Usage: npx ts-node makeAdmin.ts <email>")
  console.log("Example: npx ts-node makeAdmin.ts john@test.com")
  process.exit(1)
}

makeAdmin(email)
