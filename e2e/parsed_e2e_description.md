Spec: e2e/specs/a11y.spec.ts:

  Describe: Accessibility

    Test: The login screen has no serious accessibility violations
      1. A visitor opens the login screen
      2. Axe finds no serious or critical violations

    Test: The lobby has no serious accessibility violations
      1. Alice opens the lobby with Bob online
      2. Axe finds no serious or critical violations

    Test: The game screen has no serious accessibility violations
      1. Alice and Bob start a game on the scripted board
      2. Axe finds no serious or critical violations

Spec: e2e/specs/admin.spec.ts:

  Describe: Admin access

    Test: A regular player sees no admin entry and is turned away from /admin
      1. Alice's profile has no admin button
      2. Opening /admin directly sends her back to the lobby

    Test: An admin reaches the dashboard from the profile
      1. The admin opens their profile and taps Admin
      2. The admin dashboard is shown

Spec: e2e/specs/auth.spec.ts:

  Describe: Logging in

    Test: Log in with email and password
      1. Alice opens the login screen and logs in
      2. The lobby shows her name and stats

    Test: The session survives a reload, and no script on the page can read its token
      1. Alice logs in and reloads the page
      2. She is still logged in
      3. The refresh token is an httpOnly cookie, out of reach of page scripts

    Test: A wrong password is rejected
      1. Alice logs in with the wrong password
      2. She sees an error and stays on the login screen

    Test: Logging out returns to the login screen, also after a reload
      1. Alice opens the lobby and logs out
      2. She is on the login screen
      3. Reloading the page keeps her logged out

    Test: If loading her profile fails at start-up, the app shows the login screen, not an endless spinner
      1. Alice opens the app while the profile request fails on the network
      2. She lands on the login screen

  Describe: Registering

    Test: Register a new account
      1. A visitor switches to the register form and signs up
      2. They land in the lobby with a new player's stats

    Test: Registration rejects bad or taken usernames and emails
      1. A visitor opens the register form
      2. A two-letter username is too short
      3. A username with spaces or symbols is refused
      4. A username someone already has is refused
      5. An email someone already registered is refused
      6. The visitor is still on the register form

  Describe: Playing as a guest

    Test: Play as guest
      1. A visitor chooses Play as guest
      2. The lobby shows a guest name, starting stats and the sign-up banner

    Test: A guest who signs up keeps the stats they earned
      1. A visitor plays as a guest
      2. The guest starts a game with Bob on the scripted board
      3. The guest looks up the word they are building
      4. The guest plays CAT and Bob plays DOG, filling the board
      5. The guest wins and the lobby shows the new rating
      6. The guest signs up from the banner, keeping their stats
      7. The new account shows the stats the guest earned
      8. The stats are saved on the server: they survive a reload

    Test: After a guest signs up, others see only the new name, at once
      1. A guest and Bob are in the lobby; Bob sees the guest
      2. The guest signs up, starting fresh
      3. Bob sees the new name and no guest left behind

    Test: A guest who logs out is warned, then ends: Play as guest is a new guest
      1. A visitor plays as a guest
      2. The guest beats Bob on the scripted board
      3. Log out warns that the guest's results will be gone; Cancel keeps them in the lobby
      4. The guest logs out anyway: login screen, and Bob no longer sees them online
      5. Reloading the page keeps them logged out
      6. Play as guest starts a new guest
      7. With a new name and starting stats

    Test: The guest logout warning offers to sign up instead
      1. A visitor plays as a guest
      2. The guest presses Log out and chooses Sign up to keep them
      3. The sign-up screen opens

    Test: A guest survives a reload, and their session ends with the browser
      1. A visitor plays as a guest
      2. Reloading the page keeps the same guest
      3. The guest's session is a session cookie, which the browser drops when it closes
      4. A browser without that cookie (closed and reopened) shows the login screen

    Test: A guest survives a deploy, with their rating
      1. A visitor plays as a guest and beats Bob
      2. A new backend process starts on the same database
      3. The guest opens it: same guest, same stats, connected

    Test: A guest who signs up can start fresh instead
      1. A visitor plays as a guest
      2. The guest beats Bob in a game
      3. The guest signs up from the banner, choosing to start fresh
      4. The new account starts with default stats

Spec: e2e/specs/chat.spec.ts:

  Describe: In-game chat

    Test: Messages reach the opponent, in order, under the sender's name
      1. Alice and Bob start a game
      2. Both open the chat
      3. Alice says good luck and Bob sees it
      4. Bob replies and both see the conversation in order
      5. Sending clears the message box
      6. Bob quits; both still see the conversation, but can't write any more

    Test: Emoji from the picker go in at the cursor and reach the opponent
      1. Alice and Bob start a game and open the chat
      2. Alice types, then adds emoji from the picker
      3. Putting the cursor at the start inserts the emoji there
      4. Sending delivers the emoji and closes the picker
      5. Bob replies with an emoji only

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

  Describe: A full board

    Test: Level scores when the board fills end in a draw
      1. Alice and Bob start a game on the scripted board, level at 45-45
      2. Alice plays CAT and Bob plays DOG, filling the board
      3. Both players see a draw with no rating change
      4. Back in the lobby, both players have one draw

    Test: A draw against a stronger player gains rating, and matches the pre-game preview
      1. Alice invites Bob and the pre-game shows each their possible changes
      2. They play the scripted board to a 48-48 draw
      3. Alice gains and Bob loses the same amount, as previewed
      4. Back in the lobby, both have one draw and their new ratings

Spec: e2e/specs/invite-game.spec.ts:

  Describe: Playing a game by invitation

    Test: Invite, accept and play a full game
      1. Both players open the lobby and see each other
      2. Alice invites Bob, Bob accepts, both ready up
      3. Both see the starting word in the word box, to look it up
      4. Load the scripted board where Alice leads 45-42
      5. Alice plays CAT and both players see it
      6. Bob builds DOG and checks its definition before submitting
      7. Bob submits DOG, which fills the board
      8. Alice opens the definition of Bob's submitted word
      9. Game ends: Alice wins, Bob loses, ratings move by Elo
      10. Back in the lobby, both players' stats reflect the result
      11. Both players can invite each other again

Spec: e2e/specs/keyboard.spec.ts:

  Describe: Keyboard shortcuts

    Test: Enter submits the selected word
      1. Alice and Bob start a game on the scripted board
      2. Alice builds CAT and presses Enter
      3. CAT is played and it is Bob's turn

    Test: Escape clears the selection and the placed letter
      1. Alice and Bob start a game on the scripted board
      2. Alice builds CAT and presses Escape
      3. The word box is empty, the C is gone and it is still her turn

Spec: e2e/specs/lobby.spec.ts:

  Describe: Lobby presence

    Test: A player who logs out disappears from other players' lobbies
      1. Both players open the lobby; Bob sees Alice online
      2. Alice logs out and drops off Bob's list right away

  Describe: Invites and the pre-game lobby

    Test: An invite goes through even if someone comes online while the button is held
      1. Alice presses Invite on Bob's row and holds it
      2. Carol comes online, above Bob in the list
      3. Alice lets go: the invite reaches Bob, not anyone else
      4. Carol's row did come in above Bob's

    Test: Cancelling an invite withdraws it from the other player
      1. Alice invites Bob, who sees an Accept button
      2. Alice cancels the invite
      3. Bob's Accept button is gone and both can invite again

    Test: Leaving the pre-game lobby sends both players back to the lobby
      1. Alice invites Bob and Bob accepts
      2. Bob leaves the pre-game lobby
      3. Both are back in the lobby and can invite each other again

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

Spec: e2e/specs/phone.spec.ts:

  Describe: Phone layout

    Test: The Chat button counts unread messages until the chat is opened
      1. Alice and Bob start a game
      2. Bob's Chat button has no badge before any message
      3. Alice sends two messages; Bob's badge shows 2
      4. Bob opens the chat: both messages are there and the badge is gone
      5. Alice's own messages never count as unread for her

    Test: A word built by tapping cells
      1. Alice and Bob start a game on the scripted board
      2. Alice places C and taps C-A-T
      3. Alice submits CAT and Bob sees it

    Test: A word built by dragging across the board
      1. Alice and Bob start a game on the scripted board
      2. Alice places C and drags from C through A to T in one stroke
      3. Alice submits CAT and Bob sees it

Spec: e2e/specs/privacy.spec.ts:

  Describe: Privacy

    Test: No browser ever receives another player's email
      1. Carol, Alice and Bob are in the lobby and see each other
      2. Alice invites Bob and they start a game
      3. They chat and Alice plays CAT
      4. Bob reloads mid-game and the game is restored from the server
      5. Bob plays DOG and the game ends
      6. Each browser received the other players' names
      7. No browser received another player's email

    Test: The online players endpoint lists names, not emails
      1. Alice and Bob are in the lobby
      2. Alice asks the API who is online and gets Bob's name but not his email

Spec: e2e/specs/reconnect.spec.ts:

  Describe: Reloading the page

    Test: Mid-game, the player is back on the same board and can play on
      1. Alice and Bob start a game and Alice plays CAT
      2. Bob reloads the page on his turn
      3. Bob is back on the board with CAT, the scores and his turn
      4. Alice still sees the game, waiting for Bob
      5. Bob plays DOG and the game ends normally

    Test: In the pre-game lobby, the player is back there and can still start
      1. Alice invites Bob and Bob accepts
      2. Bob gets ready, then Alice reloads the page
      3. Alice is back in the pre-game lobby, with both ratings, and sees Bob is ready
      4. Alice gets ready and the game starts for both

    Test: In the lobby, a sent invite is still pending and can be accepted
      1. Alice invites Bob
      2. Alice reloads the page
      3. Alice still sees her invite to Bob as pending
      4. Bob accepts and both reach the pre-game lobby

    Test: Mid-game, a guest is back on the same board
      1. A visitor plays as a guest
      2. The guest and Bob start a game and the guest plays CAT
      3. The guest reloads the page
      4. The guest is back on the board with CAT and the scores
      5. Bob plays DOG and the guest sees the game end

    Test: Mid-game, a deploy leaves the game playable for both players
      1. Alice and Bob start a game and Alice plays CAT
      2. The old backend saves the game and lets go of it
      3. A new backend process starts on the same database
      4. Both players open it
      5. Bob is back on the same board, with the scores, his turn and the time left
      6. Alice is back too, waiting for Bob
      7. Bob plays DOG and the game ends normally, ratings included

    Test: Mid-game, a backend restart is invisible: no reload, the game goes on
      1. A backend of their own starts on the stack's database
      2. Alice and Bob open it, start a game and Alice plays CAT
      3. The backend gets SIGTERM and a new process starts on the same port
      4. Bob is still on the board, with the scores, his turn and the time left
      5. Bob plays DOG on the new process and the game ends normally, ratings included
      6. Neither page was reloaded

    Test: A move made while the backend restarts counts, and both players see the result
      1. A backend of their own starts on the stack's database
      2. Alice and Bob open it, start a game and Alice plays CAT
      3. The backend gets SIGTERM; while it is down, Bob plays DOG, the last word
      4. A new process starts on the same port
      5. Bob's move counted: both see the game end, ratings included
      6. Neither page was reloaded

Spec: e2e/specs/rematch.spec.ts:

  Describe: Rematch

    Test: Both agree to a rematch and play again, Bob moving first this time
      1. Alice and Bob play a game that Alice quits
      2. Bob offers a rematch and waits for Alice
      3. Alice sees the offer and accepts it
      4. Both get a new pre-game and start the game
      5. Bob moves first, and the new game's chat starts empty

    Test: Going back to the lobby takes the rematch off the table
      1. Alice and Bob play a game that Bob quits
      2. Alice offers a rematch, but Bob goes back to the lobby
      3. Alice is told Bob left, and can only go back to the lobby

Spec: e2e/specs/security-headers.spec.ts:

  Test: The app is served with a CSP that stops an injected script
    1. Alice opens the lobby
    2. The page came with the security headers
    3. A script injected into the page does not run, and the browser reports it

Spec: e2e/specs/visual.spec.ts:

  Describe: Visual regression

    Test: Login screen
      1. A visitor opens the login screen
      2. It matches the baseline

    Test: Lobby
      1. Alice opens the lobby
      2. It matches the baseline

    Test: Pre-game screen
      1. Alice invites Bob and Bob accepts
      2. It matches the baseline

    Test: Game screen
      1. Alice and Bob start a game on the scripted board
      2. It matches the baseline

    Test: Game-end banner
      1. Alice and Bob play the scripted game; Alice wins
      2. It matches the baseline

Spec: e2e/specs/word-validation.spec.ts:

  Describe: Rejected moves

    Test: A one-letter word is rejected
      1. Alice and Bob start a game on the scripted board
      2. Alice places C and submits it on its own
      3. Alice is told the word is too short and keeps her turn

    Test: Board letters cannot be traced before the new letter is placed
      1. Alice and Bob start a game on the scripted board
      2. Alice taps AT on the board but nothing is selected
      3. Once Alice places C, the same taps select AT

    Test: Only Latin letters can be placed on the board
      1. Alice and Bob start a game on the scripted board
      2. Alice types a Cyrillic С: the cell stays empty and she is asked to switch layout
      3. Alice types a digit: the cell stays empty and she is told only letters count
      4. The board still waits for a letter: tapping AT selects nothing
      5. A Latin C in the same cell is accepted and CAT can be played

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
