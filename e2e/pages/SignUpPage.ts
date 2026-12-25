import { expect, Page } from "@playwright/test"

// Guest → registered conversion (mobile/src/app/register.tsx), opened from the
// lobby's "playing as a guest" banner. Offers to keep the guest's stats or
// start fresh.
export class SignUpPage {
  constructor(private page: Page) {}

  // ---- locators ----
  get keepStatsOption() {
    return this.page.getByTestId("signup-keep-stats")
  }

  get freshStatsOption() {
    return this.page.getByTestId("signup-fresh-stats")
  }

  get submitButton() {
    return this.page.getByTestId("signup-submit")
  }

  get error() {
    return this.page.getByTestId("signup-error")
  }

  // ---- actions ----
  async register(user: { userName: string; email: string; password: string }, stats: "keep" | "fresh") {
    await expect(this.submitButton).toBeVisible()
    await (stats === "keep" ? this.keepStatsOption : this.freshStatsOption).click()
    await this.page.getByTestId("signup-email").fill(user.email)
    await this.page.getByTestId("signup-username").fill(user.userName)
    await this.page.getByTestId("signup-password").fill(user.password)
    await this.page.getByTestId("signup-confirm").fill(user.password)
    await this.submitButton.click()
  }

  // ---- assertions ----
  async expectVisible() {
    await expect(this.page).toHaveURL(/\/register$/)
    await expect(this.keepStatsOption).toBeVisible()
  }
}
