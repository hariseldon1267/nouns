import mongoose from "mongoose"
import User from "./models/User"
import dotenv from "dotenv"

dotenv.config()

// MongoDB connection
const MONGODB_URI = process.env.MONGODB_URI || "mongodb://localhost:27017/mygame"

mongoose
  .connect(MONGODB_URI)
  .then(() => console.log("Connected to MongoDB successfully."))
  .catch((err) => console.error("Could not connect to MongoDB:", err))

// Test users to seed
const testUsers = [
  {
    email: "john@test.com",
    userName: "john",
    password: "password123",
    wins: 5,
    draws: 2,
    losses: 3,
    rating: 1050
  },
  {
    email: "jane@test.com",
    userName: "jane",
    password: "password123",
    wins: 8,
    draws: 1,
    losses: 1,
    rating: 1150
  },
  {
    email: "test@test.com",
    userName: "test",
    password: "test123",
    wins: 0,
    draws: 0,
    losses: 0,
    rating: 1000
  }
]

async function seedUsers() {
  try {
    // Clear existing users
    await User.deleteMany({})
    console.log("User collection cleared successfully.")

    // Insert test users
    for (const userData of testUsers) {
      const user = new User(userData)
      await user.save() // This will trigger the password hashing middleware
      console.log(`Created user: ${userData.email}`)
    }

    console.log("\n✅ User seeding completed successfully!")
    console.log("\nTest accounts:")
    console.log("  - john@test.com / password123")
    console.log("  - jane@test.com / password123")
    console.log("  - test@test.com / test123")

    process.exit(0)
  } catch (error) {
    console.error("Error during user seeding:", error)
    process.exit(1)
  }
}

seedUsers()
