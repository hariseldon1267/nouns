import { Request, Response, NextFunction } from "express"
import User from "../../models/User"
import { verifyAccessToken } from "../auth/tokens"

// Pull a Bearer access token out of the Authorization header.
function getBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization
  if (header && header.startsWith("Bearer ")) {
    return header.slice("Bearer ".length)
  }
  return undefined
}

// Token-based auth guard: requires a valid Bearer access token.
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const payload = verifyAccessToken(getBearerToken(req))
  if (!payload) {
    return res.status(401).send("Unauthorized")
  }
  req.user = { _id: payload.sub, role: payload.role } as any
  return next()
}

// Backwards-compatible alias for routes that imported the old name.
export const isAuthenticated = requireAuth

export async function isAdmin(req: Request, res: Response, next: NextFunction) {
  const payload = verifyAccessToken(getBearerToken(req))
  if (!payload) {
    return res.status(401).send("Unauthorized")
  }

  // Trust the signed role, but confirm the user still exists and is still admin.
  if (payload.role !== "admin") {
    return res.status(403).send("Forbidden")
  }
  const user = await User.findById(payload.sub)
  if (!user || user.role !== "admin") {
    return res.status(403).send("Forbidden")
  }
  req.user = { _id: payload.sub, role: payload.role } as any
  return next()
}
