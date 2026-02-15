Spec: e2e/game-flow.spec.ts:

  Test: two players can play a full game
    1. Both players navigate to lobby
    2. Player 1 invites Player 2, Player 2 accepts
    3. Both players ready up in pre-game
    4. Game starts, grid is visible
    5. Fill grid with debug data
    6. Player 1 submits word CAT
    7. Player 2 submits word DOG
    8. Game ends, results shown
    9. Both players return to lobby
    10. Both players can invite again

  Test: two players can find match and play, third player is unaffected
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
    12. Game ends, results shown
    13. Both players return to lobby

  Test: country detection, passport collection, and country change
    1. Delete, register, and login both players with country headers
    2. Both players navigate to lobby
    3. Verify country flags in lobby
    4. Play game 1: invite, accept, ready
    5. Game 1 starts, grid is visible
    6. Fill grid with debug data
    7. Alice submits CAT
    8. Bob submits DOG
    9. Game 1 ends — Alice wins
    10. Both return to lobby
    11. Alice has 1 passport (FR), Bob has 0
    12. Bob changes country to Germany
    13. Alice sees Bob
    14. Play game 2: invite, accept, ready
    15. Game 2 starts, grid is visible
    16. Fill grid with debug data
    17. Alice submits CAT
    18. Bob submits DOG
    19. Game 2 ends — Alice wins again
    20. Both return to lobby
    21. Alice now has 2 passports (FR and DE)
