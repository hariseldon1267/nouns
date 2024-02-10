const mongoose = require("mongoose")
const readline = require("readline")
const fs = require("fs")
const Word = require("./models/Word")

mongoose.connect("mongodb://localhost:27017/mygame", {
  useNewUrlParser: true,
  useUnifiedTopology: true
})

const readInterface = readline.createInterface({
  input: fs.createReadStream("./dict/data.noun"),
  output: process.stdout,
  console: false
})

let words = []

readInterface.on("line", function (line) {
  if (line[0] !== " ") {
    const wordLine = line.split("|")
    const wordDetails = wordLine[0].split(" ")
    const word = wordDetails[4]
    const description = wordLine[1].trim()
    words.push({ word, description })
  }
})

readInterface.on("close", function () {
  console.log("Finished reading file")
  Word.deleteMany({}).then(() => {
    Word.insertMany(words).then(() => {
      console.log("Finished inserting words")
      mongoose.connection.close()
    })
  })
})

//
/*
const fs = require("fs")
const readline = require("readline")
const { mongoose } = require("mongoose")
const Word = require("./models/Word")

const path = "./dict/data.noun"

mongoose.connect("mongodb://localhost:27017/mygame", {
  useNewUrlParser: true,
  useUnifiedTopology: true
})

const promises = [] // Array to store all the promises

const readInterface = readline.createInterface({
  input: fs.createReadStream(path),
  output: process.stdout,
  console: false
})

readInterface.on("line", function (line) {
  if (line.startsWith(" ") && line.includes("|")) {
    let [word, description] = line.split("|").map((str) => str.trim())
    if (!word.includes(" ")) {
      // Only process the line if the word doesn't contain a space
      description = description.split("|")[0].trim() // Remove the additional information from the description
      promises.push(Word.create({ word, description })) // Add the promise to the array
    }
  }
})

readInterface.on("close", function () {
  Promise.all(promises) // Wait for all the promises to resolve
    .then(() => {
      console.log("Finished inserting words")
      mongoose.connection.close()
    })
    .catch((error) => {
      console.error("Error inserting words:", error)
      mongoose.connection.close()
    })
})
*/
