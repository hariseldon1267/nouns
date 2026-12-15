import { BrowserContext, Page } from "@playwright/test"

import { AdminPage } from "../pages/AdminPage"
import { GameEndPage } from "../pages/GameEndPage"
import { GamePage } from "../pages/GamePage"
import { LobbyPage } from "../pages/LobbyPage"
import { LoginPage } from "../pages/LoginPage"
import { PreGamePage } from "../pages/PreGamePage"
import { ProfilePage } from "../pages/ProfilePage"
import type { TestUser } from "./api"

// One logged-in user in their own browser context, with every screen's page
// object at hand: `alice.lobby.invite(bob.name)`, `alice.game.playWord(CAT)`.
export class Player {
  readonly login: LoginPage
  readonly lobby: LobbyPage
  readonly preGame: PreGamePage
  readonly game: GamePage
  readonly end: GameEndPage
  readonly profile: ProfilePage
  readonly admin: AdminPage

  constructor(
    readonly user: TestUser,
    readonly context: BrowserContext,
    readonly page: Page
  ) {
    this.login = new LoginPage(page)
    this.lobby = new LobbyPage(page)
    this.preGame = new PreGamePage(page)
    this.game = new GamePage(page)
    this.end = new GameEndPage(page)
    this.profile = new ProfilePage(page)
    this.admin = new AdminPage(page)
  }

  get name() {
    return this.user.userName
  }
}
