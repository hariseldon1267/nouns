// Convert an ISO 3166-1 alpha-2 country code to its emoji flag.
// e.g. "US" -> "🇺🇸", "FR" -> "🇫🇷". Port of frontend/utils/countryUtils.ts.
export function countryCodeToFlag(code: string | null | undefined): string {
  if (!code || code.length !== 2) return ""
  const upper = code.toUpperCase()
  const offset = 0x1f1e6 - 65 // regional indicator 'A' - ASCII 'A'
  return String.fromCodePoint(upper.charCodeAt(0) + offset, upper.charCodeAt(1) + offset)
}
