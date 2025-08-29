import mongoose from "mongoose"
import Word from "./models/Word"
import fs from "fs"
import readline from "readline"
import dotenv from "dotenv"

dotenv.config()

// MongoDB connection using Atlas URI
const MONGODB_URI = process.env.MONGODB_URI || "mongodb://localhost:27017/mygame"

mongoose
  .connect(MONGODB_URI)
  .then(() => console.log("Connected to MongoDB successfully."))
  .catch((err) => console.error("Could not connect to MongoDB:", err))

// Function to read words from file and insert into MongoDB
async function insertWordsFromFile(filePath: string) {
  const fileStream = fs.createReadStream(filePath)

  const rl = readline.createInterface({
    input: fileStream,
    crlfDelay: Infinity
  })

  for await (const line of rl) {
    // Each line in input.txt will be successively available here as `line`.
    const word = line.trim() // Assuming each line is a word
    if (word) {
      // Check if line is not empty
      try {
        await Word.create({ word, description: "Auto-generated description" })
        console.log(`Inserted word: ${word}`)
      } catch (error) {
        console.error(`Error inserting word ${word}:`, error)
      }
    }
  }
}

// Clear the Word collection and then populate with new words
async function seedDatabase() {
  try {
    await Word.deleteMany({})
    console.log("Word collection cleared successfully.")
    await insertWordsFromFile("./words.txt")
    console.log("Database seeding completed successfully!")
    process.exit(0)
  } catch (error) {
    console.error("Error during database seeding:", error)
    process.exit(1)
  }
}

seedDatabase()

// ++++++++++++DELETE ALL WORDS++++++++++ //

// import mongoose from "mongoose"
// import Word from "./models/Word"

// mongoose
//   .connect("mongodb://localhost:27017/mygame")
//   .then(() => console.log("Connected to MongoDB successfully."))
//   .catch((err) => console.error("Could not connect to MongoDB:", err))

// // Clear the Word collection
// Word.deleteMany({})
//   .then(() => {
//     console.log("Word collection cleared successfully.")
//     // Proceed to populate the collection with new words
//   })
//   .catch((err) => {
//     console.log("Error clearing Word collection:", err)
//   })
