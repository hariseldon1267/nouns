import Word from "../models/Word" // Adjust the import path according to your project structure

export async function getRandomWord(): Promise<string> {
  try {
    const result = await Word.aggregate([
      { $match: { $expr: { $eq: [{ $strLenCP: "$word" }, 5] } } }, // Filter for 5-letter words
      { $sample: { size: 1 } } // Randomly select one document
    ])

    if (result.length > 0) {
      // Assuming the aggregation returns an array with one document
      return result[0].word
    } else {
      throw new Error("No word found")
    }
  } catch (error) {
    console.error("Error fetching random word:", error)
    throw error // Rethrow or handle as needed
  }
}
