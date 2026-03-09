import { Page } from "@playwright/test"

export class GamePage {
  constructor(private page: Page) {}

  get grid() {
    return this.page.locator("#game-grid")
  }

  cell(row: number, col: number) {
    return this.page.locator(`[data-cell="${row}-${col}"]`)
  }

  get currentWordButton() {
    return this.page.locator(".current-word")
  }

  get submitButton() {
    return this.page.getByRole("button", { name: "V" })
  }

  get debugFillGridButton() {
    return this.page.getByRole("button", { name: "[DEBUG] Fill Grid" })
  }

  get quitGameButton() {
    return this.page.getByRole("button", { name: "Quit Game" })
  }

  get confirmQuitButton() {
    return this.page.getByRole("button", { name: "Quit" }).last()
  }
}
