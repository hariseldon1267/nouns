import mongoose from "mongoose"
import Word from "./models/Word"
import fs from "fs"
import readline from "readline"

// MongoDB connection
mongoose
  .connect("mongodb://localhost:27017/mygame")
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
Word.deleteMany({})
  .then(() => {
    console.log("Word collection cleared successfully.")
    insertWordsFromFile("./words.txt") // Adjust the path if necessary
  })
  .catch((err) => {
    console.log("Error clearing Word collection:", err)
  })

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
