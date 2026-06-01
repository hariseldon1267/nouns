import React, { FunctionComponent, useState } from "react"
import { countryCodeToFlag } from "../utils/countryUtils"

// Must match MISSED_TURN_PLACEHOLDER in backend/src/WebSocketManager.ts.
// Rendered as a "---" row scoring 0 (not clickable) to show a turn was missed.
const MISSED_TURN_PLACEHOLDER = "---"

interface SubmittedWordsProps {
  player1Words: string[]
  player2Words: string[]
  player1Email: string
  player2Email: string
  player1Score: number
  player2Score: number
  currentTurnPlayerId: string | null
  player1Id: string | null
  player2Id: string | null
  player1Country: string | null
  player2Country: string | null
  wordDefinitions: Record<string, string>
}

const SubmittedWords: FunctionComponent<SubmittedWordsProps> = ({
  player1Words,
  player2Words,
  player1Email,
  player2Email,
  player1Score,
  player2Score,
  currentTurnPlayerId,
  player1Id,
  player2Id,
  player1Country,
  player2Country,
  wordDefinitions
}) => {
  const [selectedWord, setSelectedWord] = useState<string | null>(null)

  console.log("SubmittedWords:", { player1Id, player2Id, currentTurnPlayerId })
  const getTextColor = (playerId: string | null) => {
    return playerId === currentTurnPlayerId ? "bg-green-500 text-black" : "bg-transparent text-white"
  }

  const handleWordClick = (word: string) => {
    const definition = wordDefinitions[word.toLowerCase()]
    if (definition) {
      setSelectedWord(word)
    }
  }

  const renderWordList = (words: string[]) => (
    <ul className="text-white text-xs">
      {words.map((word, index) => {
        if (word === MISSED_TURN_PLACEHOLDER) {
          return (
            <li
              key={index}
              data-testid="missed-turn"
              className="flex justify-between px-3 py-1 border-b border-gray-600 last:border-b-0 text-white"
              title="Turn missed"
            >
              <span className="font-medium tracking-widest">{MISSED_TURN_PLACEHOLDER}</span>
              <span className="text-gray-300">0</span>
            </li>
          )
        }
        const hasDefinition = !!wordDefinitions[word.toLowerCase()]
        return (
          <li
            key={index}
            className={`flex justify-between px-3 py-1 border-b border-gray-600 last:border-b-0 ${hasDefinition ? "hover:bg-gray-700 cursor-pointer" : ""}`}
            onClick={() => handleWordClick(word)}
          >
            <span className="font-medium uppercase">{word}</span>
            <span className="text-gray-300">{word.length}</span>
          </li>
        )
      })}
    </ul>
  )

  return (
    <>
      <div className="flex justify-between items-start w-3/4 mx-auto mt-4 gap-4">
        <div className="flex-1" data-testid="words-player1">
          <div className={`px-3 py-2 rounded-t-lg border-2 border-white ${getTextColor(player1Id)} flex justify-between font-bold`}>
            <span className="text-sm truncate pr-2">{player1Country ? countryCodeToFlag(player1Country) + " " : ""}{player1Email}</span>
            <span>{player1Score}</span>
          </div>
          <div className="border-2 border-t-0 border-white rounded-b-lg bg-gray-800 max-h-32 overflow-y-auto">
            {player1Words.length > 0 ? (
              renderWordList(player1Words)
            ) : (
              <div className="px-3 py-2 text-gray-400 text-xs text-center">No words yet</div>
            )}
          </div>
        </div>

        <div className="flex-1" data-testid="words-player2">
          <div className={`px-3 py-2 rounded-t-lg border-2 border-white ${getTextColor(player2Id)} flex justify-between font-bold`}>
            <span className="text-sm truncate pr-2">{player2Country ? countryCodeToFlag(player2Country) + " " : ""}{player2Email}</span>
            <span>{player2Score}</span>
          </div>
          <div className="border-2 border-t-0 border-white rounded-b-lg bg-gray-800 max-h-32 overflow-y-auto">
            {player2Words.length > 0 ? (
              renderWordList(player2Words)
            ) : (
              <div className="px-3 py-2 text-gray-400 text-xs text-center">No words yet</div>
            )}
          </div>
        </div>
      </div>

      {selectedWord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={() => setSelectedWord(null)}>
          <div className="absolute inset-0 bg-black bg-opacity-50" />
          <div className="relative bg-gray-800 border border-gray-600 rounded-lg px-6 py-4 max-w-sm mx-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-white text-lg font-bold uppercase mb-2">{selectedWord}</h3>
            <p className="text-gray-300 text-sm leading-relaxed">{wordDefinitions[selectedWord.toLowerCase()]}</p>
            <button
              className="mt-3 text-gray-400 hover:text-white text-xs"
              onClick={() => setSelectedWord(null)}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  )
}

export default SubmittedWords
