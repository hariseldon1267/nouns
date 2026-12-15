# Handoff 2 — Phone viewport, visual snapshots, accessibility

Read `README.md` in this folder and `e2e/README.md` first.

## A. Phone-viewport project

The app is mobile-first and since Dec 2026 has two layouts (`useLayout()` in
`mobile/src/hooks/use-layout.tsx`, breakpoint 900px). All projects are desktop,
so **only the wide layout is tested**. Add a project such as
`{ name: "mobile-chrome", use: { ...devices["Pixel 7"] } }` (and optionally
`devices["iPhone 14"]` on WebKit).

Things that differ on phone and will need page-object support:
- Chat is a modal opened by a "Chat" button with an unread badge (wide: inline).
  Give the button a testID and add `GamePage.openChat()` that works in both
  layouts.
- The lobby is one scrolling column with logout pinned at the bottom.
- Cell clicks vs taps: `hasTouch` devices — `click()` still works; consider
  `tap()` for one spec to exercise the touch path, and the drag-select gesture
  (`GameBoard.tsx`, RNGH Pan) — a drag across cells building a word is worth one
  test.

Decide which specs run on phone (probably the @smoke ones + chat) rather than
doubling the whole suite; use `grep`/`testMatch` on the project.

## B. Visual regression

Add `toHaveScreenshot()` checks for the key screens in both layouts: login
(wide split + phone), lobby, pre-game, game, game-end banner.
- Mask dynamic content: user names (random suffixes), ratings, the timer, the
  random starting word (or load the scripted board first), the online-users list.
- Screenshots differ per OS/fonts: generate baselines on Linux (CI) — e.g. run
  in the official Playwright Docker image locally (`mcr.microsoft.com/playwright`)
  and document `npx playwright test --update-snapshots` usage.
- Keep them in a separate `specs/visual.spec.ts` tagged `@visual` so they can be
  excluded locally on macOS/Windows.

## C. Accessibility

Add `@axe-core/playwright` (root devDependency) and a `specs/a11y.spec.ts` that
runs `new AxeBuilder({ page }).analyze()` on login, lobby and game, asserting no
`serious`/`critical` violations. Expect real findings (React Native Web renders
`div`s; Pressables may lack roles/labels; colour contrast on grey text). Fix
cheap ones in the app (`accessibilityRole`, `accessibilityLabel`), and record
the rest with `.disableRules()` + a comment explaining why, rather than hiding
them silently.

## Done when

New projects/specs are green in CI, baselines are committed, and
`e2e/README.md` documents how to update snapshots.
