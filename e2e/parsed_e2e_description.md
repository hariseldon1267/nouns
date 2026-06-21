Spec: e2e/game-flow.spec.ts:

  Test: Invite, accept, play
    1. Both players navigate to lobby
    2. Player 1 invites Player 2, Player 2 accepts
    3. Both players ready up in pre-game
    4. Game starts, grid is visible
    5. Fill grid with debug data
    6. Player 1 submits word CAT
    7. Player 2 selects DOG and checks definition before submitting
    8. Player 1 clicks submitted word DOG and sees definition
    9. Game ends — Player 1 wins with +16, Player 2 loses with -16
    10. Both players return to lobby
    11. Lobby stats updated — P1: 1016 rating, 1W. P2: 984 rating, 1L
    12. Both players can invite again

  Test: 2 players find match, play. 3rd player is unaffected
    1. All three players navigate to lobby
    2. Player 1 invites Player 3 before finding match
    3. Player 1 clicks Find Match, Player 2 is not matched yet
    4. Player 2 clicks Find Match, both get matched
    5. Player 3 stays in lobby, invite from Player 1 is cleared
    6. Player 3 searches for match but nobody available, then cancels
    7. Both matched players ready up in pre-game
    8. Game starts, grid is visible
    9. Fill grid with debug data
    10. Player 1 submits word CAT
    11. Player 2 submits word DOG
    12. Game ends — Player 1 wins with +16, Player 2 loses with -16
    13. Both players return to lobby
    14. Lobby stats updated — P1: 1016 rating, 1W. P2: 984 rating, 1L

  Test: Country - detection, collection, change
    1. Delete, register, and login both players with country headers
    2. Both players navigate to lobby
    3. Verify country flags in lobby
    4. Play game 1: invite, accept, ready
    5. Game 1 starts, grid is visible
    6. Fill grid with debug data
    7. Alice submits CAT
    8. Bob submits DOG
    9. Game 1 ends — Alice wins with +16, Bob loses with -16
    10. Both return to lobby
    11. Alice has 1 passport (FR), Bob has 0
    12. Bob changes country to Germany
    13. Alice sees Bob
    14. Play game 2: invite, accept, ready
    15. Game 2 starts, grid is visible
    16. Fill grid with debug data
    17. Alice submits CAT
    18. Bob submits DOG
    19. Game 2 ends — Alice wins with +15, Bob loses with -15
    20. Both return to lobby
    21. Alice now has 2 passports (FR and DE)

  Test: Quit - right after game starts
    1. Both players navigate to lobby
    2. Invite, accept, ready up
    3. Game starts
    4. Player 1 quits immediately
    5. Player 1 loses with -16, Player 2 wins with +16
    6. Both return to lobby
    7. Lobby stats updated — P1: 984 rating, 1L. P2: 1016 rating, 1W

  Test: Quit - after submitting a word
    1. Both players navigate to lobby
    2. Invite, accept, ready up
    3. Game starts
    4. Fill grid with debug data
    5. Player 1 submits word CAT
    6. Player 1 quits after submitting
    7. Player 1 loses with -16, Player 2 wins with +16
    8. Both return to lobby
    9. Lobby stats updated — P1: 984 rating, 1L. P2: 1016 rating, 1W

  Test: Missed turn - placeholder appears for the player who timed out
    1. Both players navigate to lobby
    2. Invite, accept, ready up
    3. Game starts
    4. Player 1 misses their turn
    5. A 
    6. Player 2 misses their turn too
    7. Player 2

  Test: Missed turns - missing 2 turns forfeits the game (lose, like a quit)
    1. Both players navigate to lobby
    2. Invite, accept, ready up
    3. Game starts
    4. Player 1 misses twice (player 2 once) via forced timeouts
    5. Player 1 loses with -16, Player 2 wins with +16
    6. Both return to lobby with updated stats

  Test: Logout - other player sees user disappear from lobby
    1. Both players navigate to lobby
    2. Player 2 sees Player 1 in user list
    3. Player 1 logs out, Player 2 sees them disappear
