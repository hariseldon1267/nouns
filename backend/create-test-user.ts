import mongoose from "mongoose"
import User from "./models/User"
import dotenv from "dotenv"

dotenv.config()

const MONGODB_URI = process.env.MONGODB_URI || "mongodb://localhost:27017/mygame"

mongoose
  .connect(MONGODB_URI)
  .then(() => console.log("Connected to MongoDB successfully."))
  .catch((err) => console.error("Could not connect to MongoDB:", err))

async function createTestUser() {
  try {
    // Check if test user already exists
    const existingUser = await User.findOne({ email: "test@example.com" })
    
    if (existingUser) {
      console.log("Test user already exists!")
      return
    }

    // Create test user
    const testUser = new User({
      email: "test@example.com",
      password: "testpassword123", // Will be hashed automatically by the pre-save hook
      wins: 0,
      draws: 0,
      losses: 0
    })

    await testUser.save()
    console.log("Test user created successfully!")
    console.log("Email: test@example.com")
    console.log("Password: testpassword123")
    
    process.exit(0)
  } catch (error) {
    console.error("Error creating test user:", error)
    process.exit(1)
  }
}

createTestUser()