// components/ButtonContainer.tsx

import React, { FunctionComponent } from "react"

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
  const wordToDisplay = currentWord.length > 0 ? currentWord : lastSubmittedWord
  return (
    <div id="button-container" className="flex justify-between items-center border-2 border-white p-2 w-80 mx-auto">
      {isMyTurn ? (
        <button onClick={handleResetSelection} className="reset-button bg-red-500 text-white px-4 py-2">
          X
        </button>
      ) : (
        <div className="px-4 py-2 invisible">X</div>
      )}
      <span className="current-word text-white flex-1 text-center">{wordToDisplay}</span>
      {isMyTurn ? (
        <button className="submit-button bg-green-500 text-white px-4 py-2" onClick={handleSubmit}>
          V
        </button>
      ) : (
        <div className="px-4 py-2 invisible">V</div>
      )}
    </div>
  )
}

export default ButtonContainer
