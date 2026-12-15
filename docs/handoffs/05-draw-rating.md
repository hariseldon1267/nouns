# Handoff 5 — Draws should change ratings

Read `README.md` in this folder first. This is an **app fix**, followed by e2e tests.

## Owner's decision

A draw changes ratings like normal Elo: if a lower-rated player draws with a
higher-rated one, the lower-rated player **gains** points and the higher-rated
player **loses** them. Between equal ratings a draw changes nothing.

## Current behaviour (wrong)

- The pre-game preview already uses the right formula:
  `draw: Math.round(kFactor * (0.5 - expected))` in `createPreGame`
  (`backend/src/WebSocketManager.ts`, around line 414). It's shown by
  `PreGameView.tsx` ("Draw").
- The real result ignores it. `updateUserStats` only adds 1 to `draws` in all
  three branches (user vs user around line 1129, guest vs guest around line
  1000, guest vs user around line 1070), and `game-ended` sends
  `ratingChange: 0`.

## What to do

1. Work out draw ratings with the same Elo maths as wins and losses (see
   `calculateNewEloRatings`; add a draw variant or a general
   `newRating(rating, opponent, score)` with score 1 / 0.5 / 0). The preview
   and the result must use **one shared function**, so they can't drift apart
   again. Rounding: make sure the preview number equals the real change.
2. Apply it in all three paths (registered users, guests, mixed), and return
   the changes so `game-ended` sends the real `ratingChange`.
3. Unit tests in `backend/src/__tests__/` (the rating code has some already):
   unequal ratings → lower gains, higher loses, equal amounts; equal ratings →
   0; preview equals result.
4. E2E: in `e2e/specs/game-end.spec.ts` the draw test currently uses equal
   ratings and expects no change. Add a draw between unequal ratings (for
   example 1200 vs 1000 via `seedUser`/`players.create` with `rating`) that
   checks the "Draw!" banner change, the profile ratings and the pre-game
   preview numbers. There is an Elo helper in `e2e/support/`; extend it with a
   draw case instead of hard-coding numbers.
5. Update the "Draw" note in `e2e/README.md` if it mentions "no rating change".

## Done when

Unit and e2e tests above pass on all browsers, and the preview and result
always agree.
