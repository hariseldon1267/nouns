import React, { useState } from "react"
import { User } from "../types/user"
import { countryCodeToFlag } from "../utils/countryUtils"
import PassportsModal from "./PassportsModal"
import CountrySelect from "./CountrySelect"

type LobbyProps = {
  onlineUsers: User[]
  onInvite: (userId: string) => void
  onCancelInvite: (userId: string) => void
  waitingForResponse: { [key: string]: boolean }
  receivedInvites: { [key: string]: boolean }
  onAcceptInvite: (userId: string) => void
  currentUserId: string | null
  currentUserEmail: string | null
  currentUserStats: { rating: number; wins: number; losses: number; draws: number }
  currentUserCountry: string | null
  isSearching: boolean
  onFindMatch: () => void
  onCancelFindMatch: () => void
  isGuest: boolean
}

const Lobby: React.FC<LobbyProps> = ({
  onlineUsers,
  onInvite,
  onCancelInvite,
  waitingForResponse,
  receivedInvites,
  onAcceptInvite,
  currentUserId,
  currentUserEmail,
  currentUserStats,
  currentUserCountry,
  isSearching,
  onFindMatch,
  onCancelFindMatch,
  isGuest
}) => {
  const [showPassports, setShowPassports] = useState(false)
  const [showCountrySelect, setShowCountrySelect] = useState(false)

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-black text-white">
      <div className="text-center">
        {/* Player Stats */}
        <div className="mb-8 p-4 bg-gray-800 rounded-lg" data-testid="player-stats">
          <div className="flex items-center justify-center gap-2 mb-2">
            {currentUserCountry && (
              <span className="text-2xl">{countryCodeToFlag(currentUserCountry)}</span>
            )}
            <p className="text-lg font-semibold">{currentUserEmail}</p>
            {!isGuest && (
              <button
                onClick={() => setShowCountrySelect(true)}
                className="text-gray-400 hover:text-white text-xs"
                title="Change country"
              >
                &#9998;
              </button>
            )}
          </div>
          <div className="flex gap-6 justify-center text-sm">
            <div>
              <span className="text-gray-400">Rating:</span>{" "}
              <span className="font-bold text-yellow-400">{currentUserStats.rating}</span>
            </div>
            <div>
              <span className="text-gray-400">W:</span>{" "}
              <span className="font-bold text-green-400">{currentUserStats.wins}</span>
            </div>
            <div>
              <span className="text-gray-400">L:</span>{" "}
              <span className="font-bold text-red-400">{currentUserStats.losses}</span>
            </div>
            <div>
              <span className="text-gray-400">D:</span>{" "}
              <span className="font-bold text-gray-300">{currentUserStats.draws}</span>
            </div>
          </div>
          {!isGuest && (
            <button
              onClick={() => setShowPassports(true)}
              className="mt-3 px-4 py-1.5 bg-gray-700 hover:bg-gray-600 text-sm rounded transition-colors"
            >
              Passports
            </button>
          )}
        </div>

        <div className="mb-6">
          {isSearching ? (
            <div className="flex items-center justify-center gap-4">
              <span className="text-lg text-yellow-400">Searching...</span>
              <button
                onClick={onCancelFindMatch}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded"
                data-testid="cancel-find-match"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              onClick={onFindMatch}
              className="px-6 py-3 bg-green-600 hover:bg-green-700 text-white text-lg font-semibold rounded-lg"
              data-testid="find-match"
            >
              Find Match
            </button>
          )}
        </div>

        <h2 className="text-2xl font-bold mb-6">Online Users</h2>
        <ul className="space-y-4">
          {onlineUsers.filter((user) => user._id !== currentUserId).map((user) => (
            <li key={user._id} className="flex items-center justify-between gap-4 p-3 bg-gray-800 rounded-lg min-w-96">
              <div className="flex flex-col">
                <span className="text-lg">
                  {user.country ? countryCodeToFlag(user.country) + " " : ""}{user.userName || user.email}
                </span>
                <span className="text-sm text-gray-400">Rating: {user.rating}</span>
              </div>
              {waitingForResponse[user._id] ? (
                <button onClick={() => onCancelInvite(user._id)} className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded">
                  Cancel
                </button>
              ) : receivedInvites[user._id] ? (
                <button onClick={() => onAcceptInvite(user._id)} className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded">
                  Accept
                </button>
              ) : (
                <button onClick={() => onInvite(user._id)} className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded">
                  Invite
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
      {showPassports && (
        <PassportsModal onClose={() => setShowPassports(false)} />
      )}
      {showCountrySelect && (
        <CountrySelect
          currentCountry={currentUserCountry}
          onClose={() => setShowCountrySelect(false)}
        />
      )}
    </div>
  )
}

export default Lobby
