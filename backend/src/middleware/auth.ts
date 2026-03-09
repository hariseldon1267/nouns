import { Request, Response, NextFunction } from "express"
import User from "../../models/User"

export function isAuthenticated(req: Request, res: Response, next: NextFunction) {
  if (req.isAuthenticated()) {
    return next()
  }
  res.status(401).send("Unauthorized")
}

export async function isAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated()) {
    return res.status(401).send("Unauthorized")
  }

  try {
    const user = await User.findById(req.user._id)
    if (!user || user.role !== "admin") {
      return res.status(403).send("Forbidden")
    }
    next()
  } catch (error) {
    res.status(500).send("Server error")
  }
}
