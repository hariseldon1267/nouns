import { expect } from "@playwright/test"

import type { GameHistory, TestApi } from "./api"
import { CAT, DOG } from "./board"
import type { Player } from "./player"

// Multi-step journeys shared by several specs. Each is covered on its own by a
// dedicated spec; elsewhere it's just the way to reach the state under test.

export async function openLobbies(...players: Player[]) {
  for (const player of players) await player.lobby.open()
}

// Both players mark ready in the pre-game screen and the board appears.
export async function readyUp(p1: Player, p2: Player) {
  await p1.preGame.ready()
  await p2.preGame.ready()
  await p1.game.expectVisible()
  await p2.game.expectVisible()
}

// From two open lobbies to a running game: invite → accept → ready.
export async function startGameByInvite(host: Player, guest: Player) {
  await host.lobby.invite(guest.name)
  await guest.lobby.accept(host.name)
  await readyUp(host, guest)
}

// Loads the scripted board (support/board.ts) into the players' live game and
// waits until both screens show it. Returns the game id.
export async function loadScriptedBoard(api: TestApi, p1: Player, p2: Player, history?: GameHistory) {
  const gameId = await api.gameIdFor(p1.user)
  await api.fillGrid(gameId, history)
  await expect(p1.game.cell(0, 1)).toHaveText("A")
  await expect(p2.game.cell(0, 1)).toHaveText("A")
  return gameId
}

// Both players leave the end-of-game banner for the lobby.
export async function returnToLobby(...players: Player[]) {
  for (const player of players) await player.end.backToLobby()
  for (const player of players) await expect(player.lobby.onlineUsersHeading).toBeVisible()
}

// Plays the scripted game to its end: loads the board, `first` (player 1, who
// moves first and leads 45–42) plays CAT, `second` plays DOG, filling the board.
// `first` wins.
export async function playScriptedGame(api: TestApi, first: Player, second: Player) {
  await loadScriptedBoard(api, first, second)
  await first.game.playWord(CAT)
  await second.game.expectCell(CAT.place.cell, CAT.place.letter)
  await second.game.playWord(DOG)
}
