import React from "react"

interface User {
  _id: string
  email: string
  wins: number
  losses: number
  draws: number
  rating: number
  role: "user" | "admin"
}

interface AdminUserCardProps {
  user: User
  onClose: () => void
}

const AdminUserCard: React.FC<AdminUserCardProps> = ({ user, onClose }) => {
  const totalGames = user.wins + user.losses + user.draws
  const winRate = totalGames > 0 ? ((user.wins / totalGames) * 100).toFixed(1) : "0.0"

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black bg-opacity-50 backdrop-blur-sm z-40"
        onClick={onClose}
      />

      {/* Modal */}
      <div className="fixed inset-0 flex items-center justify-center z-50 p-4">
        <div className="bg-white rounded-lg shadow-xl max-w-md w-full p-6 relative">
          {/* Close Button */}
          <button
            onClick={onClose}
            className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 transition"
          >
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>

          {/* Header */}
          <div className="mb-6">
            <h2 className="text-2xl font-bold text-gray-800 mb-2">User Details</h2>
            <p className="text-gray-600">{user.email}</p>
            {user.role === "admin" && (
              <span className="inline-block mt-2 px-3 py-1 bg-purple-100 text-purple-700 text-sm font-semibold rounded-full">
                Admin
              </span>
            )}
          </div>

          {/* Stats */}
          <div className="space-y-4">
            {/* Rating */}
            <div className="bg-blue-50 rounded-lg p-4">
              <div className="text-sm text-gray-600 mb-1">Current Rating</div>
              <div className="text-3xl font-bold text-blue-600">{user.rating}</div>
            </div>

            {/* Games Summary */}
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-gray-50 rounded-lg p-4">
                <div className="text-sm text-gray-600 mb-1">Total Games</div>
                <div className="text-2xl font-semibold text-gray-800">{totalGames}</div>
              </div>
              <div className="bg-green-50 rounded-lg p-4">
                <div className="text-sm text-gray-600 mb-1">Win Rate</div>
                <div className="text-2xl font-semibold text-green-600">{winRate}%</div>
              </div>
            </div>

            {/* Detailed Stats */}
            <div className="border-t pt-4">
              <h3 className="text-sm font-semibold text-gray-700 mb-3">Game Results</h3>
              <div className="space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-gray-600">Wins</span>
                  <span className="font-semibold text-green-600">{user.wins}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-gray-600">Losses</span>
                  <span className="font-semibold text-red-600">{user.losses}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-gray-600">Draws</span>
                  <span className="font-semibold text-gray-600">{user.draws}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Close Button */}
          <button
            onClick={onClose}
            className="mt-6 w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2 px-4 rounded-lg transition"
          >
            Close
          </button>
        </div>
      </div>
    </>
  )
}

export default AdminUserCard
