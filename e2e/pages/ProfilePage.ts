import { expect, Page } from "@playwright/test"

// Profile screen (mobile/src/app/profile.tsx): country picker and passports.
export class ProfilePage {
  constructor(private page: Page) {}

  // Only shown to admins.
  get adminButton() {
    return this.page.getByTestId("profile-admin")
  }

  get backButton() {
    return this.page.getByTestId("profile-back")
  }

  passport(countryCode: string) {
    return this.page.getByTestId(`passport-${countryCode}-collected`)
  }

  passportCount(count: number) {
    return this.page.getByText(new RegExp(`Passports \\(${count}/`))
  }

  async openPassports() {
    await this.page.getByTestId("passports").click()
  }

  async closePassports() {
    await this.page.getByTestId("passports-close").click()
  }

  async changeCountry(search: string, countryCode: string) {
    await this.page.getByTestId("change-country").click()
    await this.page.getByTestId("country-search").fill(search)
    await this.page.getByTestId(`country-${countryCode}`).click()
  }

  async back() {
    await this.backButton.click()
  }

  async expectPassports(count: number, collected: string[] = []) {
    await expect(this.passportCount(count)).toBeVisible()
    for (const code of collected) await expect(this.passport(code)).toBeVisible()
  }
}
