import React, { useState } from "react"
import { countryCodeToFlag, COUNTRIES } from "../utils/countryUtils"

const baseUrl = process.env.NODE_ENV === "production" ? "" : "http://localhost:4000"

type CountrySelectProps = {
  currentCountry: string | null
  onClose: () => void
}

const CountrySelect: React.FC<CountrySelectProps> = ({ currentCountry, onClose }) => {
  const [search, setSearch] = useState("")
  const [saving, setSaving] = useState(false)

  const filtered = search
    ? COUNTRIES.filter((c) => c.name.toLowerCase().includes(search.toLowerCase()) || c.code.toLowerCase().includes(search.toLowerCase()))
    : COUNTRIES

  const handleSelect = async (code: string) => {
    setSaving(true)
    try {
      const res = await fetch(`${baseUrl}/api/settings/country`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ country: code })
      })
      if (res.ok) {
        // Reload the page to refresh country everywhere
        window.location.reload()
      } else {
        console.error("Failed to update country")
        setSaving(false)
      }
    } catch (error) {
      console.error("Error updating country:", error)
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black bg-opacity-75" />
      <div
        className="relative bg-gray-800 border border-gray-600 rounded-lg w-full max-w-md max-h-[80vh] mx-4 shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center p-4 border-b border-gray-700">
          <h2 className="text-xl font-bold text-white">Select Country</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-white">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="p-4 border-b border-gray-700">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search countries..."
            className="w-full bg-gray-700 text-white px-4 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <div className="overflow-y-auto flex-1">
          {filtered.map((country) => {
            const isSelected = currentCountry === country.code
            return (
              <button
                key={country.code}
                onClick={() => handleSelect(country.code)}
                disabled={saving}
                className={`w-full flex items-center gap-3 px-4 py-3 hover:bg-gray-700 text-left ${
                  isSelected ? "bg-gray-700 border-l-2 border-blue-500" : ""
                } ${saving ? "opacity-50" : ""}`}
              >
                <span className="text-2xl">{countryCodeToFlag(country.code)}</span>
                <span className="text-white">{country.name}</span>
                {isSelected && <span className="ml-auto text-blue-400 text-sm">Current</span>}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export default CountrySelect
