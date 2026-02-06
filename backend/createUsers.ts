import mongoose from "mongoose"
import User from "./models/User"
import dotenv from "dotenv"

dotenv.config()

const users = [
  {
    email: "alice@test.com",
    userName: "alice",
    password: "password123"
  },
  {
    email: "bob@test.com",
    userName: "bob",
    password: "password123"
  },
  {
    email: "charlie@test.com",
    userName: "charlie",
    password: "password123"
  }
]

async function createUsers() {
  try {
    await mongoose.connect(process.env.MONGODB_URI || "mongodb://localhost:27017/wordy-game")
    console.log("Connected to MongoDB")

    // Clear existing users (optional - comment out if you want to keep existing)
    await User.deleteMany({})
    console.log("Cleared existing users")

    // Create new users
    for (const userData of users) {
      const user = new User(userData)
      await user.save()
      console.log(`Created user: ${userData.email}`)
    }

    console.log("\nAll users created successfully!")
    console.log("\nTest credentials:")
    users.forEach(u => {
      console.log(`  Email: ${u.email}, Password: ${u.password}`)
    })

    await mongoose.connection.close()
  } catch (error) {
    console.error("Error creating users:", error)
    process.exit(1)
  }
}

createUsers()
