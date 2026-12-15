import Word from "../models/Word" // Adjust the import path according to your project structure
import geoip from "geoip-country"
import { Request } from "express"
import { ELO_K, expectedScore, ratingChange } from "./elo"

// Elo maths lives in ./elo (shared by the pre-game preview and game results);
// these wrappers keep the older winner/loser API.
export function calculateEloExpectedScore(playerRating: number, opponentRating: number): number {
  return expectedScore(playerRating, opponentRating)
}

export function calculateNewEloRatings(
  winnerRating: number,
  loserRating: number,
  kFactor: number = ELO_K
): { winnerNewRating: number; loserNewRating: number } {
  return {
    winnerNewRating: winnerRating + ratingChange(winnerRating, loserRating, 1, kFactor),
    loserNewRating: loserRating + ratingChange(loserRating, winnerRating, 0, kFactor)
  }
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
