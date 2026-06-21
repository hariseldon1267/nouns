import { Page } from "@playwright/test"

// Locators for the Expo web game screen (mobile/src/app/game.tsx + GameBoard /
// SubmittedWords). Each board cell carries testID `cell-{row}-{col}` on both the
// empty-cell TextInput and the filled-cell Pressable, so the same locator works
// for typing a new letter and for selecting/asserting a filled cell.
export class GamePage {
  constructor(private page: Page) {}

  get grid() {
    return this.page.getByTestId("game-grid")
  }

  cell(row: number, col: number) {
    return this.page.getByTestId(`cell-${row}-${col}`)
  }

  get currentWordButton() {
    return this.page.getByTestId("current-word")
  }

  get submitButton() {
    return this.page.getByTestId("submit-word")
  }

  get quitGameButton() {
    return this.page.getByTestId("quit-game")
  }

  get confirmQuitButton() {
    return this.page.getByTestId("confirm-quit")
  }

  get player1Words() {
    return this.page.getByTestId("words-player1")
  }

  get player2Words() {
    return this.page.getByTestId("words-player2")
  }

  // Missed-turn "---" markers within a given player's column.
  missedTurns(column: "player1" | "player2") {
    return this.page.getByTestId(`words-${column}`).getByTestId("missed-turn")
  }
}
