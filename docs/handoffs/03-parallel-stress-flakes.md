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

## Progress (2026-12-18)

Baseline at `--workers=4 --repeat-each=3`: 3 failed / 345, all "a press in the
lobby list does nothing" (two Accepts, one Invite). Fixed so far:

- **Presses swallowed by list updates** (`addce8a`): root cause of symptom 1.
  The browser sends `click` to the common ancestor of the pointer-down and
  pointer-up targets; Playwright checks only the pointer-down. An
  `online-users-update` that moved the rows in between made the pointer come up
  over another row. The lobby now holds a snapshot of the list while a row is
  pressed (`mobile/src/lobby/use-held-while-pressed.ts`). Two gotchas found on the
  way: RNW reports `onPressIn` only 50ms into a press (so the hold also starts on
  the row's raw `onPointerDown`), and Firefox/WebKit hit-test `mouseup` after the
  `pointerup` handlers (so the release waits a tick). Test: `lobby.spec.ts`
  "An invite goes through even if someone comes online while the button is held"
  (9/9 fail without the fix, 30/30 pass with it). Real users hit this too.
- **Boot never finishing on a failed request** (`c4577b8`): from symptom 2. A
  failed fetch in the auth bootstrap left the app on the spinner forever. Test:
  `auth.spec.ts` "If loading her profile fails at start-up…".

After the fixes: 1 failed / 363 in each of two runs, both WebKit, not yet green
twice, so `workers` stays at 2. Both runs' traces show **WebKit-wide stalls**:
every page in the test stops painting for 4–7s at the same moment (no frames, no
requests), which no app code explains. Both failures went through these stalls:

- `game-end` "Quitting after scoring…": Bob's page stuck on the boot spinner. The
  bundle loaded, then a 7s stall delayed the first request (`/auth/refresh`) past
  `LobbyPage.open()`'s 5s check. So symptom 2 is now "slow", not "stuck".
- `game-end` "Level scores…": Bob's **Accept** click completed cleanly per
  Playwright (visible, stable, scrolled into view, no interception), yet his row
  still showed Accept 13s later, so `onPress` never ran. Not the shifted-rows
  bug (the hold covers that). **Open**: the stalls came right after this click,
  and it may be a different swallowed press. Next step: temporary `console.log`
  in `acceptInvite` and in the row's pointer/click handlers, captured via
  `page.on("console")` and printed only on failure, during 4-worker runs
  (WebKit only: `--project=webkit` reaches the load faster).

Symptom 3 ("Connecting…") was not seen in ~1000 runs; treat it as fixed by
`fbf2819`.

## How to debug (what worked on 2026-12-18)

**Catch a failure with logs, print them only when it fails.** Put temporary
`console.log`s in the app (e.g. `acceptInvite` in `mobile/src/lobby/use-lobby.ts`,
with `Math.round(performance.now())` timestamps), collect them in the spec and
dump them in a `catch` around the failing assertion:

```ts
const log: string[] = []
alice.page.on("console", (m) => log.push(m.text()))
// …
try {
  await expect(alice.lobby.cancelInviteButton(bob.name)).toBeVisible()
} catch (e) {
  console.log("DBGLOG\n" + log.join("\n"))
  throw e
}
```

Then loop until it fails: `npx playwright test <spec> -g "<title>"
--project=webkit --workers=4 --repeat-each=12 --reporter=line > log`, and grep
the log for `DBGLOG`. The stack serves a fresh build each run, so app logs are
picked up without restarting anything (unless `npm run e2e:stack` is running).

**Log which element each pointer event hits, and when the list changes.**
Inject this with `page.evaluate(fs.readFileSync(...))` from a plain `.js` file.
Inline TypeScript in `evaluate` with `!` or casts broke the spec transform.

```js
(() => {
  const d = (el) => el?.closest ? `${el.closest("[data-testid]")?.getAttribute("data-testid")} in ${el.closest("[data-testid^=user-row]")?.getAttribute("data-testid")}` : "?"
  for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "pointercancel"])
    window.addEventListener(t, (e) => console.log(Math.round(performance.now()), t, d(e.target)), true)
  new MutationObserver(() => console.log(Math.round(performance.now()), "rows:",
    Array.from(document.querySelectorAll("[data-testid^=user-row]")).map((r) => r.getAttribute("data-testid").slice(9, 14)).join(",")))
    .observe(document.body, { childList: true, subtree: true })
})()
```

`click undefined in undefined`, or a `mouseup` on a different row than the
`mousedown`, means the press was swallowed. A `rows:` line between them shows
the list moved.

**Read the trace without the UI.** Unzip `test-results/<test>/trace.zip` into a
*new* directory. `N-trace.trace` is JSON lines, one file per page:
- `type: "screencast-frame"` (`timestamp`, `sha1` → `resources/<sha1>`, a JPEG
  you can open). A gap of several seconds on **every** page at once is a
  browser/machine stall, not the app.
- `type: "before"/"log"/"after"` with the same `callId` is Playwright's own log
  for an action (scrolling, "performing click action", any "intercepts pointer
  events" retries).
- `N-trace.network`: each line's `snapshot` has `request.url`,
  `response.status` and `startedDateTime`. A long gap between the bundle and
  `/auth/refresh` means a slow boot.

**Things that are easy to trip over:**
- Playwright checks the hit target only on the first event (pointer-down). A
  later `mouseup` landing elsewhere goes unreported.
- RNW's `Pressable` fires `onPressIn` 50ms after pointer-down (`delayPressIn`).
  Use the raw `onPointerDown` for anything that must happen at once.
- Firefox/WebKit hit-test `mouseup`/`click` after `pointerup` handlers run.
  Don't change the layout in a `pointerup` handler.
- Hand-rolled `page.mouse` presses need `scrollIntoViewIfNeeded()` first (the
  online list is long under load), and a check of what's actually under the
  pointer. See `LobbyPage.holdInvite()`.

## Done when

Root causes are fixed in the app (each with a unit test where feasible) or
written up for the owner, and `--workers=4 --repeat-each=3` is green twice in a
row. Then consider raising `workers` (e.g. `CI ? 2 : 4`) and update the comment
in `playwright.config.ts` and `e2e/README.md`.
