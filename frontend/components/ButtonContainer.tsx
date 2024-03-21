// components/ButtonContainer.tsx

import React, { FunctionComponent } from "react"

interface ButtonContainerProps {
  handleSubmit: () => void
  handleResetSelection: () => void
  currentWord: string
  lastSubmittedWord: string
}

const ButtonContainer: FunctionComponent<ButtonContainerProps> = ({
  handleSubmit,
  handleResetSelection,
  currentWord,
  lastSubmittedWord
}) => {
  const wordToDisplay = currentWord.length > 0 ? currentWord : lastSubmittedWord
  return (
    <div id="button-container" className="flex justify-between items-center border-2 border-white p-2 w-80 mx-auto">
      <button onClick={handleResetSelection} className="reset-button bg-red-500 text-white px-4 py-2">
        X
      </button>
      <span className="current-word text-white flex-1 text-center">{wordToDisplay}</span>{" "}
      <button className="submit-button bg-green-500 text-white px-4 py-2" onClick={handleSubmit}>
        V
      </button>
    </div>
  )
}

export default ButtonContainer
