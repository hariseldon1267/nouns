import { expect, Page } from "@playwright/test"

// Admin dashboard (mobile/src/app/admin/index.tsx). Its guard sends non-admins
// back to the lobby.
export class AdminPage {
  constructor(private page: Page) {}

  get title() {
    return this.page.getByTestId("admin-title")
  }

  // Opens /admin directly by URL, as someone typing it in would.
  async open() {
    await this.page.goto("/admin")
  }

  async expectVisible() {
    await expect(this.title).toHaveText("Admin Panel")
  }
}
