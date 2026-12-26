import { expect, Page } from "@playwright/test"

import type { CellRef, ScriptedWord } from "../support/board"
import { isPhoneLayout } from "../support/layout"

// Game screen (mobile/src/app/game.tsx + GameBoard / SubmittedWords). Each board
// cell carries testID `cell-{row}-{col}` on both the empty-cell TextInput and the
// filled-cell Pressable, so one locator works for typing a letter and for
// selecting/asserting a filled cell.
export class GamePage {
  constructor(private page: Page) {}

  // ---- locators ----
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

  get timer() {
    return this.page.getByTestId("turn-timer")
  }

  get turnIndicator() {
    return this.page.getByTestId("turn-indicator")
  }

  score(column: "player1" | "player2") {
    return this.page.getByTestId(`words-${column}`).getByTestId("player-score")
  }

  // Transient toast for a rejected move (client- or server-side validation).
  get wordError() {
    return this.page.getByTestId("word-error")
  }

  // Chat is inline beside the board on the wide (desktop) layout, and a modal
  // behind the "Chat" button (with an unread badge) on phones.
  get openChatButton() {
    return this.page.getByTestId("open-chat")
  }

  get unreadBadge() {
    return this.page.getByTestId("chat-unread")
  }

  // The chat itself (messages + composer), wherever it is shown.
  get chatPanel() {
    return this.page.getByTestId("chat-panel")
  }

  // Shown in place of the composer once the game is over.
  get chatClosedNote() {
    return this.page.getByTestId("chat-closed")
  }

  get closeChatButton() {
    return this.page.getByTestId("close-chat")
  }

  get chatInput() {
    return this.page.getByTestId("chat-input")
  }

  get chatMessages() {
    return this.page.getByTestId("chat-message")
  }

  get emojiToggle() {
    return this.page.getByTestId("chat-emoji-toggle")
  }

  get emojiPicker() {
    return this.page.getByTestId("chat-emoji-picker")
  }

  get definitionWord() {
    return this.page.getByTestId("def-word")
  }

  get definitionText() {
    return this.page.getByTestId("def-text")
  }

  // ---- actions ----
  async placeLetter([row, col]: CellRef, letter: string) {
    await this.cell(row, col).fill(letter)
  }

  async selectPath(path: CellRef[]) {
    for (const [row, col] of path) await this.cell(row, col).click()
  }

  // Same, with touchscreen taps (needs a hasTouch context, e.g. a phone project).
  async tapPath(path: CellRef[]) {
    for (const [row, col] of path) await this.cell(row, col).tap()
  }

  // One continuous drag through the cells' centres (the board's pan gesture),
  // instead of a tap per cell.
  async dragPath(path: CellRef[]) {
    const centres = []
    for (const [row, col] of path) {
      const box = await this.cell(row, col).boundingBox()
      if (!box) throw new Error(`cell ${row},${col} is not on screen`)
      centres.push({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
    }
    const [first, ...rest] = centres
    await this.page.mouse.move(first.x, first.y)
    await this.page.mouse.down()
    for (const point of rest) await this.page.mouse.move(point.x, point.y, { steps: 8 })
    await this.page.mouse.up()
  }

  // Places the word's new letter and traces its path, without submitting.
  async buildWord(word: ScriptedWord) {
    await this.placeLetter(word.place.cell, word.place.letter)
    await this.selectPath(word.path)
    await expect(this.currentWordButton).toHaveText(word.word)
  }

  async playWord(word: ScriptedWord) {
    await this.buildWord(word)
    await this.submitButton.click()
  }

  // Shows the chat: opens the modal on phones; a no-op on wide screens, where
  // it's always shown.
  async openChat() {
    if (isPhoneLayout(this.page) && !(await this.chatPanel.isVisible())) await this.openChatButton.click()
    await expect(this.chatPanel).toBeVisible()
  }

  // Phones only: back from the chat modal to the board.
  async closeChat() {
    await this.closeChatButton.click()
    await expect(this.chatPanel).toBeHidden()
  }

  // Back to the board if the chat covers it (an open modal on phones); a no-op
  // on wide screens.
  async hideChat() {
    if (isPhoneLayout(this.page) && (await this.chatPanel.isVisible())) await this.closeChat()
  }

  // Sends a message, opening the chat first if needed.
  async sendChat(message: string) {
    await this.openChat()
    await this.chatInput.fill(message)
    await this.page.getByTestId("chat-send").click()
  }

  // Inserts an emoji from the picker at the cursor, opening the picker if needed.
  async pickEmoji(emoji: string) {
    if (!(await this.emojiPicker.isVisible())) await this.emojiToggle.click()
    await this.emojiPicker.getByRole("button", { name: `Insert ${emoji}`, exact: true }).click()
  }

  async clickSend() {
    await this.page.getByTestId("chat-send").click()
  }

  // Keyboard shortcuts (web): Enter submits the selected word, Escape clears it.
  async pressKey(key: "Enter" | "Escape") {
    await this.page.keyboard.press(key)
  }

  async quit() {
    await this.quitGameButton.click()
    await this.confirmQuitButton.click()
  }

  // Taps a word (the one being built, or a submitted one) to open its definition.
  async openDefinition(word: string, where: "current" | "player1" | "player2" = "current") {
    if (where === "current") await this.currentWordButton.click()
    else await (where === "player1" ? this.player1Words : this.player2Words).getByText(word, { exact: true }).click()
    await expect(this.definitionWord).toHaveText(word)
  }

  async closeDefinition() {
    // The backdrop closes the popup; click its corner, away from the card.
    await this.page.getByTestId("def-backdrop").click({ position: { x: 5, y: 5 } })
    await expect(this.definitionWord).toBeHidden()
  }

  // ---- assertions ----
  async expectVisible() {
    await expect(this.grid).toBeVisible()
  }

  // The starting word: the middle row's letters.
  async startingWord() {
    const letters = await Promise.all([0, 1, 2, 3, 4].map((col) => this.cell(2, col).innerText()))
    return letters.map((l) => l.trim()).join("")
  }

  async expectCell([row, col]: CellRef, letter: string) {
    await expect(this.cell(row, col)).toContainText(letter)
  }

  // An empty cell is a text input waiting for a letter.
  async expectSelected(path: CellRef[], selected: boolean) {
    for (const [row, col] of path) await expect(this.cell(row, col)).toHaveAttribute("aria-pressed", String(selected))
  }

  async expectEmptyCell([row, col]: CellRef) {
    await expect(this.cell(row, col)).toHaveValue("")
  }

  // After the game: the conversation is still there, but nothing can be sent.
  async expectChatClosed() {
    await expect(this.chatClosedNote).toHaveText("Game over: chat is closed")
    await expect(this.chatInput).toBeHidden()
  }

  async expectError(message: string) {
    await expect(this.wordError).toHaveText(message)
  }

  async expectTurn(whose: "mine" | "opponent") {
    await expect(this.turnIndicator).toHaveText(whose === "mine" ? "Your turn" : "Opponent's turn")
  }

  // Seconds left on the turn clock, as shown ("85").
  async secondsLeft(): Promise<number> {
    await expect(this.timer).toHaveText(/^\d{1,2}$/)
    return Number(await this.timer.textContent())
  }

  // Waits until the turn clock is down to `seconds` or less (`timeout`: how
  // long that may take, in ms; the clock runs in real time).
  async expectSecondsLeftAtMost(seconds: number, { timeout }: { timeout: number }) {
    await expect
      .poll(() => this.secondsLeft(), { message: `turn clock at ${seconds}s or less`, timeout })
      .toBeLessThanOrEqual(seconds)
  }

  // The turn clock shows whole seconds and is counting down (its text changes
  // within a couple of ticks).
  async expectTimerRunning() {
    await expect(this.timer).toHaveText(/^\d{1,2}$/)
    const shown = await this.timer.textContent()
    await expect(this.timer).not.toHaveText(shown ?? "")
  }

  async expectScores(scores: { player1: number; player2: number }) {
    await expect(this.score("player1")).toHaveText(String(scores.player1))
    await expect(this.score("player2")).toHaveText(String(scores.player2))
  }
}
