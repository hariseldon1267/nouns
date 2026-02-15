import Word from "../models/Word" // Adjust the import path according to your project structure
import geoip from "geoip-country"
import { Request } from "express"

/**
 * Calculate expected score for Elo rating
 * @param playerRating - Current player's rating
 * @param opponentRating - Opponent's rating
 * @returns Expected score (probability of winning) between 0 and 1
 */
export function calculateEloExpectedScore(playerRating: number, opponentRating: number): number {
  return 1 / (1 + Math.pow(10, (opponentRating - playerRating) / 400))
}

/**
 * Calculate new Elo ratings after a game
 * @param winnerRating - Winner's current rating
 * @param loserRating - Loser's current rating
 * @param kFactor - K-factor for rating adjustment (default: 32)
 * @returns New ratings for both players
 */
export function calculateNewEloRatings(
  winnerRating: number,
  loserRating: number,
  kFactor: number = 32
): { winnerNewRating: number; loserNewRating: number } {
  const winnerExpected = calculateEloExpectedScore(winnerRating, loserRating)
  const loserExpected = calculateEloExpectedScore(loserRating, winnerRating)

  const winnerNewRating = Math.round(winnerRating + kFactor * (1 - winnerExpected))
  const loserNewRating = Math.round(loserRating + kFactor * (0 - loserExpected))

  return { winnerNewRating, loserNewRating }
}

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

/**
 * Detect country from request using Cloudflare header or geoip fallback
 * @param req - Express request or object with headers and ip
 * @returns ISO 3166-1 Alpha-2 country code (e.g. "US") or null
 */
export function getCountryFromRequest(req: { headers: Record<string, any>; ip?: string }): string | null {
  // Check Cloudflare header first (free, zero overhead)
  const cfCountry = req.headers["cf-ipcountry"]
  if (cfCountry && cfCountry !== "XX" && cfCountry !== "T1") {
    return cfCountry as string
  }

  // Fallback: geoip-country lookup for local dev
  const ip = req.ip || req.headers["x-forwarded-for"]
  if (ip) {
    const cleanIp = typeof ip === "string" ? ip.replace(/^::ffff:/, "") : ip
    const result = geoip.lookup(cleanIp)
    if (result) {
      return result.country
    }
  }

  return null
}
