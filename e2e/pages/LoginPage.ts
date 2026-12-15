import { expect, Page } from "@playwright/test"

// Login screen (mobile/src/app/login.tsx): log in, register and "Play as guest"
// on one screen. The mode toggle switches between the login and register forms.
export class LoginPage {
  constructor(private page: Page) {}

  // ---- locators ----
  get emailInput() {
    return this.page.getByTestId("auth-email")
  }

  get passwordInput() {
    return this.page.getByTestId("auth-password")
  }

  // Register mode only.
  get userNameInput() {
    return this.page.getByTestId("auth-username")
  }

  get submitButton() {
    return this.page.getByTestId("auth-submit")
  }

  get modeToggle() {
    return this.page.getByTestId("auth-mode-toggle")
  }

  get playAsGuestButton() {
    return this.page.getByTestId("play-as-guest")
  }

  get error() {
    return this.page.getByTestId("auth-error")
  }

  // ---- actions ----
  async open() {
    await this.page.goto("/login")
    await expect(this.submitButton).toBeVisible()
  }

  async logIn(email: string, password: string) {
    await this.emailInput.fill(email)
    await this.passwordInput.fill(password)
    await this.submitButton.click()
  }

  async switchToRegister() {
    await this.modeToggle.click()
    await expect(this.userNameInput).toBeVisible()
  }

  // Fills the register form (switch to it first) and submits.
  async register(user: { userName: string; email: string; password: string }) {
    await this.userNameInput.fill(user.userName)
    await this.emailInput.fill(user.email)
    await this.passwordInput.fill(user.password)
    await this.submitButton.click()
  }

  async playAsGuest() {
    await this.playAsGuestButton.click()
  }

  // ---- assertions ----
  async expectVisible() {
    await expect(this.page).toHaveURL(/\/login$/)
    await expect(this.submitButton).toBeVisible()
  }

  async expectError(message: string) {
    await expect(this.error).toHaveText(message)
  }
}
