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

  const words = []
  const batchSize = 1000 // Insert 1000 words at a time
  let processedCount = 0

  for await (const line of rl) {
    const word = line.trim()
    if (word) {
      words.push({ word, description: "Auto-generated description" })
      
      // Insert batch when we reach batchSize
      if (words.length === batchSize) {
        try {
          await Word.insertMany(words)
          processedCount += words.length
          console.log(`Inserted batch: ${processedCount} words total`)
          words.length = 0 // Clear the array
        } catch (error) {
          console.error(`Error inserting batch:`, error)
        }
      }
    }
  }

  // Insert remaining words if any
  if (words.length > 0) {
    try {
      await Word.insertMany(words)
      processedCount += words.length
      console.log(`Inserted final batch: ${processedCount} words total`)
    } catch (error) {
      console.error(`Error inserting final batch:`, error)
    }
  }

  console.log(`Total words processed: ${processedCount}`)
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
