// components/ButtonContainer.tsx

import React, { FunctionComponent } from 'react';

interface ButtonContainerProps {
  handleSubmit: () => void;
  resetGrid: () => void;
}

const ButtonContainer: FunctionComponent<ButtonContainerProps> = ({ handleSubmit, resetGrid }) => {
  return (
    <div id="button-container" className="border-2 border-white p-2">
      <button className="bg-gray-300 text-black px-4 py-2" onClick={handleSubmit}>
        Submit
      </button>
      <button className="bg-gray-300 text-black px-4 py-2" onClick={resetGrid}>
        Reset
      </button>
    </div>
  );
};

export default ButtonContainer;
