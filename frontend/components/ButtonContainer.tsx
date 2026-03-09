// components/ButtonContainer.tsx

import React, { FunctionComponent, useState } from "react"

const baseUrl = process.env.NODE_ENV === "production" ? "" : "http://localhost:4000"

interface ButtonContainerProps {
  handleSubmit: () => void
  handleResetSelection: () => void
  currentWord: string
  lastSubmittedWord: string
  isMyTurn: boolean
}

const ButtonContainer: FunctionComponent<ButtonContainerProps> = ({
  handleSubmit,
  handleResetSelection,
  currentWord,
  lastSubmittedWord,
  isMyTurn
}) => {
  const [definitionWord, setDefinitionWord] = useState<string | null>(null)
  const [definition, setDefinition] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const wordToDisplay = currentWord.length > 0 ? currentWord : lastSubmittedWord

  const handleWordClick = async () => {
    if (!wordToDisplay) return
    setLoading(true)
    try {
      const res = await fetch(`${baseUrl}/api/word/${wordToDisplay.toLowerCase()}`, {
        credentials: "include"
      })
      const data = await res.json()
      if (data.exists) {
        setDefinitionWord(wordToDisplay)
        setDefinition(data.description)
      } else {
        setDefinitionWord(wordToDisplay)
        setDefinition(null)
      }
    } catch {
      setDefinitionWord(wordToDisplay)
      setDefinition(null)
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <div id="button-container" className="flex justify-between items-center border-2 border-white p-2 w-80 mx-auto">
        {isMyTurn ? (
          <button onClick={handleResetSelection} className="reset-button bg-red-500 text-white px-4 py-2">
            X
          </button>
        ) : (
          <div className="px-4 py-2 invisible">X</div>
        )}
        <button
          className="current-word text-white flex-1 text-center bg-transparent border-none cursor-pointer hover:underline"
          onClick={handleWordClick}
          disabled={!wordToDisplay || loading}
        >
          {wordToDisplay}
        </button>
        {isMyTurn ? (
          <button className="submit-button bg-green-500 text-white px-4 py-2" onClick={handleSubmit}>
            V
          </button>
        ) : (
          <div className="px-4 py-2 invisible">V</div>
        )}
      </div>

      {definitionWord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={() => setDefinitionWord(null)}>
          <div className="absolute inset-0 bg-black bg-opacity-50" />
          <div className="relative bg-gray-800 border border-gray-600 rounded-lg px-6 py-4 max-w-sm mx-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-white text-lg font-bold uppercase mb-2">{definitionWord}</h3>
            <p className="text-gray-300 text-sm leading-relaxed">
              {definition || "Word not found in dictionary"}
            </p>
            <button
              className="mt-3 text-gray-400 hover:text-white text-xs"
              onClick={() => setDefinitionWord(null)}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  )
}

export default ButtonContainer
