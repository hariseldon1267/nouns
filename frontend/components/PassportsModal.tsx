import React, { useEffect, useState } from "react"
import { countryCodeToFlag, COUNTRIES } from "../utils/countryUtils"

const baseUrl = process.env.NODE_ENV === "production" ? "" : "http://localhost:4000"

type PassportsModalProps = {
  onClose: () => void
}

const PassportsModal: React.FC<PassportsModalProps> = ({ onClose }) => {
  const [passports, setPassports] = useState<string[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch(`${baseUrl}/api/passports`, { method: "GET", credentials: "include" })
      .then((res) => res.json())
      .then((data) => {
        setPassports(data.passports || [])
        setLoading(false)
      })
      .catch((error) => {
        console.error("Failed to fetch passports:", error)
        setLoading(false)
      })
  }, [])

  const passportSet = new Set(passports)

  // Sort: beaten countries first, then alphabetical
  const sortedCountries = [...COUNTRIES].sort((a, b) => {
    const aCollected = passportSet.has(a.code)
    const bCollected = passportSet.has(b.code)
    if (aCollected && !bCollected) return -1
    if (!aCollected && bCollected) return 1
    return a.name.localeCompare(b.name)
  })

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black bg-opacity-75" />
      <div
        className="relative bg-gray-800 border border-gray-600 rounded-lg w-full max-w-2xl max-h-[80vh] mx-4 shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center p-4 border-b border-gray-700">
          <h2 className="text-xl font-bold text-white">
            Passports ({passports.length}/{COUNTRIES.length})
          </h2>
          <button onClick={onClose} className="text-gray-400 hover:text-white">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="overflow-y-auto p-4">
          {loading ? (
            <p className="text-gray-400 text-center">Loading...</p>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
              {sortedCountries.map((country) => {
                const collected = passportSet.has(country.code)
                return (
                  <div
                    key={country.code}
                    data-testid={`passport-${country.code}`}
                    data-collected={String(collected)}
                    className={`flex flex-col items-center p-2 rounded ${collected ? "bg-gray-700" : "bg-gray-800"}`}
                  >
                    <span className={`text-2xl ${collected ? "" : "grayscale opacity-30"}`}>
                      {countryCodeToFlag(country.code)}
                    </span>
                    <span className={`text-xs mt-1 text-center ${collected ? "text-white" : "text-gray-600"}`}>
                      {country.name}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default PassportsModal
