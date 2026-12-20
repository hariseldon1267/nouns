import express, { Request, Response } from "express"
import mongoose from "mongoose"
import User from "../../models/User"
import Word from "../../models/Word"
import { isAuthenticated, isAdmin } from "../middleware/auth"

const router = express.Router()

router.get("/check", isAuthenticated, async (req: Request, res: Response) => {
  try {
    const user = await User.findById((req.user as any)._id)
    res.json({ isAdmin: user?.role === "admin" })
  } catch (error) {
    console.error("Error checking admin status:", error)
    res.status(500).send({ error: "Failed to check admin status" })
  }
})

router.get("/users", isAdmin, async (req: Request, res: Response) => {
  try {
    const users = await User.find({}, "-password").sort({ rating: -1 }).lean()
    res.json({ users, count: users.length })
  } catch (error) {
    console.error("Error fetching users:", error)
    res.status(500).send({ error: "Failed to fetch users" })
  }
})

router.get("/users/:userId", isAdmin, async (req: Request<{ userId: string }>, res: Response) => {
  const { userId } = req.params

  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return res.status(400).send({ error: "Invalid user ID format" })
  }

  try {
    const user = await User.findById(userId, "-password").lean()
    if (!user) {
      return res.status(404).send({ error: "User not found" })
    }
    res.json({ user })
  } catch (error) {
    console.error("Error fetching user:", error)
    res.status(500).send({ error: "Failed to fetch user" })
  }
})

router.get("/words", isAdmin, async (req: Request, res: Response) => {
  try {
    const page = parseInt(req.query.page as string) || 1
    const limit = parseInt(req.query.limit as string) || 50
    const search = (req.query.search as string) || ""

    const skip = (page - 1) * limit

    const query = search ? { word: { $regex: search, $options: "i" } } : {}

    const totalWords = await Word.countDocuments(query)
    const words = await Word.find(query).sort({ word: 1 }).skip(skip).limit(limit).lean()

    res.json({
      words,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(totalWords / limit),
        totalWords,
        limit
      }
    })
  } catch (error) {
    console.error("Error fetching words:", error)
    res.status(500).send({ error: "Failed to fetch words" })
  }
})

router.post("/words", isAdmin, async (req: Request, res: Response) => {
  try {
    const { word, description } = req.body ?? {}

    if (!word || !description) {
      return res.status(400).send({ error: "Word and description are required" })
    }

    const existingWord = await Word.findOne({ word: word.toLowerCase() })
    if (existingWord) {
      return res.status(400).send({ error: "Word already exists in database" })
    }

    const newWord = new Word({
      word: word.toLowerCase(),
      description
    })

    await newWord.save()
    res.status(201).json({ word: newWord })
  } catch (error) {
    console.error("Error adding word:", error)
    res.status(500).send({ error: "Failed to add word" })
  }
})

router.delete("/words/:wordId", isAdmin, async (req: Request<{ wordId: string }>, res: Response) => {
  const { wordId } = req.params

  if (!mongoose.Types.ObjectId.isValid(wordId)) {
    return res.status(400).send({ error: "Invalid word ID format" })
  }

  try {
    const deletedWord = await Word.findByIdAndDelete(wordId)
    if (!deletedWord) {
      return res.status(404).send({ error: "Word not found" })
    }
    res.json({ message: "Word deleted successfully", word: deletedWord })
  } catch (error) {
    console.error("Error deleting word:", error)
    res.status(500).send({ error: "Failed to delete word" })
  }
})

export default router
