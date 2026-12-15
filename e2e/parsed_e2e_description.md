Spec: e2e/specs/country.spec.ts:

  Describe: Countries and passports

    Test: Country is detected at sign-up, shown as a flag, collected as a passport and can be changed
      1. Each player sees the other's flag in the lobby
      2. Game 1: Alice beats Bob
      3. Alice has collected a French passport; Bob has none
      4. Bob changes his country to Germany and Alice sees the new flag
      5. Game 2: Alice beats Bob again; the higher-rated winner gains less
      6. Alice now holds French and German passports

Spec: e2e/specs/game-end.spec.ts:

  Describe: Ending a game early

    Test: Quitting right after the game starts loses it
      1. Alice and Bob start a game
      2. Alice quits immediately
      3. Alice loses and Bob wins, each told why
      4. Back in the lobby, both players' stats reflect the result

    Test: Quitting after scoring a word still loses it
      1. Alice and Bob start a game on the scripted board
      2. Alice plays CAT, then quits
      3. Alice loses and Bob wins despite Alice's lead
      4. Back in the lobby, both players' stats reflect the result

    Test: A missed turn shows a '---' placeholder to both players
      1. Alice and Bob start a game
      2. Alice's turn runs out
      3. Both players see one placeholder in Alice's column and none in Bob's
      4. Bob's turn runs out too
      5. Each column now shows one placeholder

    Test: Missing two turns forfeits the game
      1. Alice and Bob start a game
      2. Alice misses two turns (Bob misses one in between)
      3. Alice forfeits and Bob wins, each told why
      4. Back in the lobby, both players' stats reflect the result

Spec: e2e/specs/invite-game.spec.ts:

  Describe: Playing a game by invitation

    Test: Invite, accept and play a full game
      1. Both players open the lobby and see each other
      2. Alice invites Bob, Bob accepts, both ready up
      3. Load the scripted board where Alice leads 45-42
      4. Alice plays CAT and both players see it
      5. Bob builds DOG and checks its definition before submitting
      6. Bob submits DOG, which fills the board
      7. Alice opens the definition of Bob's submitted word
      8. Game ends: Alice wins, Bob loses, ratings move by Elo
      9. Back in the lobby, both players' stats reflect the result
      10. Both players can invite each other again

Spec: e2e/specs/lobby.spec.ts:

  Describe: Lobby presence

    Test: A player who logs out disappears from other players' lobbies
      1. Both players open the lobby; Bob sees Alice online
      2. Alice logs out and drops off Bob's list right away

Spec: e2e/specs/matchmaking.spec.ts:

  Describe: Find Match

    Test: Two searching players are matched; a third player is unaffected
      1. All three players open the lobby
      2. Alice sends Carol an invite before searching
      3. Alice searches and is queued alone; Bob stays in the lobby
      4. Bob searches and the two are matched into a pre-game
      5. Carol stays in the lobby and Alice's pending invite is withdrawn
      6. Carol searches with nobody else waiting, stays queued, then cancels
      7. The matched players ready up and play the scripted game to the end
      8. Back in the lobby, both players' stats reflect the result

Spec: e2e/specs/word-validation.spec.ts:

  Describe: Rejected moves

    Test: A one-letter word is rejected
      1. Alice and Bob start a game on the scripted board
      2. Alice places C and submits it on its own
      3. Alice is told the word is too short and keeps her turn

    Test: A word without a new letter is rejected
      1. Alice and Bob start a game on the scripted board
      2. Alice traces AT from letters already on the board and submits
      3. Alice is told to place a new letter and keeps her turn

    Test: A word that leaves out the new letter is rejected
      1. Alice and Bob start a game on the scripted board
      2. Alice places C but traces AT next to it and submits
      3. Alice is told to use the new letter and keeps her turn

    Test: A word that is not in the dictionary is rejected
      1. Alice and Bob start a game on the scripted board
      2. Alice submits CBP
      3. Alice is told the word was not found and keeps her turn
      4. The letter Alice placed is removed from both boards
      5. Alice can still play a valid word on the same turn

    Test: A word that was already played is rejected
      1. Alice and Bob start a game where Bob already played CAT
      2. Alice submits CAT
      3. Alice is told the word was already used and keeps her turn

    Test: The starting word cannot be played again
      1. Alice and Bob start a game whose starting word is RADON
      2. Alice submits RADON
      3. Alice is told she can't use the starting word and keeps her turn
