import { BrowserContext, expect, Page } from "@playwright/test"

import { LobbyPage } from "../pages/LobbyPage"
import { LoginPage } from "../pages/LoginPage"
import { SignUpPage } from "../pages/SignUpPage"
import { DEFAULT_RATING, type TestUser } from "./api"
import { Player } from "./player"

// localStorage key the web app keeps a guest under (mobile/src/lib/guestStorage.ts).
const GUEST_KEY = "guestPlayer"

// Someone who has opened the app but isn't logged in: a fresh browser context
// with no stored session. For specs that exercise the real login, register and
// guest flows; every other spec logs in over the API via `players.create`.
export class Visitor {
  readonly login: LoginPage
  readonly lobby: LobbyPage
  readonly signUp: SignUpPage

  constructor(
    readonly context: BrowserContext,
    readonly page: Page
  ) {
    this.login = new LoginPage(page)
    this.lobby = new LobbyPage(page)
    this.signUp = new SignUpPage(page)
  }

  // Plays as a guest from the login screen and returns them as a Player, so the
  // shared flows (invites, games) work for guests too. A guest's name and id
  // come from the guest record the app just created.
  async playAsGuest(): Promise<Player> {
    await this.login.open()
    await this.login.playAsGuest()
    await expect(this.lobby.guestBanner).toBeVisible()

    const stored = await this.page.evaluate((key) => window.localStorage.getItem(key), GUEST_KEY)
    if (!stored) throw new Error("Play as guest did not store a guest record")
    const { guestId } = JSON.parse(stored) as { guestId: string }
    const name = `Guest-${guestId.slice(-6)}`
    const user: TestUser = { id: guestId, email: name, userName: name, password: "", rating: DEFAULT_RATING }
    return new Player(user, this.context, this.page)
  }
}
