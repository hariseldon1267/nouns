# Handoff 3 — Flakes that appear only under heavy parallel load

Read `README.md` in this folder first. This is an **investigation**: the goal is
to find app-side causes, not to make tests more forgiving.

## Context

The suite runs with `workers: 2` (`playwright.config.ts`) — verified stable with
`npx playwright test --workers=2 --repeat-each=3` (132/132 over two rounds).
At `--workers=4 --repeat-each=3` (all browsers) roughly 3–4 of 66 runs fail.
Three real bugs were already found and fixed while getting here (see README), so
assume what remains may also be real.

Reproduce:

```bash
npx playwright test --workers=4 --repeat-each=3 --reporter=line
E2E_STACK_LOGS=1 npx playwright test ...   # include backend logs
```

Traces are kept on failure (`test-results/*/trace.zip`; open with
`npx playwright show-trace`). Extracting screencast frames from the zip around
the failing action was the most useful technique so far.

## Symptoms seen (after the fixes)

1. **Invite click has no effect** (mostly Firefox). `LobbyPage.invite()` clicks
   Invite on the opponent's row; Playwright reports the click done, but the
   button never turns into "Cancel" and the opponent never receives the invite.
   The row had appeared ~40ms before the click; the layout was already wide (so
   not the hydration flip). `invite()` in `mobile/src/lobby/use-lobby.ts`
   returns early if `socket` or `currentUserId` is null — check whether either
   can be null while the lobby shows "Connected", and whether a just-mounted
   RNW `Pressable` can miss a click under load. Logging in `invite()` (temporary)
   plus `page.on("console")` in a scratch spec will settle it quickly.
   Also seen once at **2 workers** (2026-12-15, Firefox, `auth.spec.ts` "start
   fresh", the guest inviting Bob): 1 failure in 194 runs, not reproducible in
   74 reruns. The trace shows the click done and no "Cancel" on any row, so the
   press went nowhere rather than to another row.
   Same day, WebKit, 2 workers: Bob's **Accept** click did nothing (his row still
   showed Accept, Alice's still showed Cancel; 1 in 195 runs). Both sightings were
   on a long online list that parallel tests keep updating, which points at
   `online-users-update` re-renders swallowing presses on rows
   (`OnlineUserRow` in `mobile/src/app/index.tsx`).
2. **Page stuck on the boot spinner** (WebKit). The second player's page never
   leaves the root `ActivityIndicator` (`RootNavigator` in
   `mobile/src/app/_layout.tsx`, `!ready`). In the trace,
   `/api/getCurrentGameState` had status -1 (no response) although the backend
   logged handling every request. Check: is the request being aborted by a
   navigation/reload? Does `AuthProvider`'s bootstrap
   (`mobile/src/auth/auth-context.tsx`, ~line 102) set `ready` if
   `loadRegisteredUser()` throws on a network error? (It doesn't look like it —
   a failed fetch there would leave the spinner forever; that alone is worth
   fixing: always set `ready`, fall back to logged-out.)
3. **Lobby stuck on "Connecting…"** (WebKit) — seen before the single-flight
   refresh fix (`fbf2819`); may be gone. Re-check; if it persists, log
   `connect_error` in `mobile/src/net/socket-context.tsx`.

## Done when

Root causes are fixed in the app (each with a unit test where feasible) or
written up for the owner, and `--workers=4 --repeat-each=3` is green twice in a
row. Then consider raising `workers` (e.g. `CI ? 2 : 4`) and update the comment
in `playwright.config.ts` and `e2e/README.md`.
