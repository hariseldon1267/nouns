# Handoff 16: Expo SDK 56 → 57 → 58

Read `README.md` in this folder first. Do handoff 12 first (SDK 56 patch
releases). Independent of the backend handoffs (13–15): it can run in
parallel with them, in its own session.

## Why

The app is on SDK 56 (React Native 0.85, React 19.2). SDK 58 (RN 0.89, React
19.3) is current. Expo supports only recent SDKs in Expo Go and its services,
so the gap grows more expensive the longer it waits. SDK 58 needs Node
`^22.13 || ^24.3 || ^26`. Node 24 is fine.

**One SDK at a time**: 56 → 57, green, commit; then 57 → 58. Expo's upgrade
docs and each SDK's changelog/blog post list the breaking changes. Read the
versioned docs, as `mobile/AGENTS.md` says.

## What the app uses that's likely to break

- **`react-native-gesture-handler` 2.31 → 3.x** (major). Used in
  `src/app/_layout.tsx` (`GestureHandlerRootView`) and
  `src/game/GameBoard.tsx` (`Gesture` builder + `GestureDetector`: the board's
  drag-to-select). Read the v3 migration guide: if the builder API is
  deprecated or changed, port `GameBoard.tsx`. This is the board's core
  interaction. e2e covers it on web, nobody covers it on native.
- **`react-native-worklets` 0.8 → 0.14** and **reanimated 4.3 → 4.8**:
  `scheduleOnRN` in `GameBoard.tsx` and `components/animated-icon.tsx`;
  `Animated`, `FadeInDown`, `LinearTransition`, `Keyframe`, `FadeIn` in
  `game/SubmittedWords.tsx`, `components/animated-icon*.tsx`,
  `components/ui/collapsible.tsx`. Check the worklets changelog for renamed
  APIs.
- **`react-native-web` 0.21 → 0.22**: the whole web app (what e2e and
  production serve) runs on it. Expect visual baseline changes.
- **expo-router 56 → 58**: `experiments.typedRoutes` and
  `experiments.reactCompiler` in `app.json` may have graduated or moved.
  Check the changelog. The wide-layout routes (`useLayout`/`WIDE_ROUTES`)
  and the static web export (`web.output: "static"`) must keep working: the
  backend serves `mobile/dist` with `extensions: ["html"]`.
- **`eslint-config-expo` 56 → 58**: the React Compiler rules may get
  stricter. `npm run lint` must stay at zero warnings. Fix the code, don't
  disable rules.
- **`@types/react` 19.3**, TypeScript stays on `~6.0.3` (see the README's
  watch list about TS 7).
- `npm audit --omit=dev` after 12 (2026-12-21): 10 findings left, all in
  Expo's build tooling (`@expo/cli` pins zod 3.x; `decode-uri-component`,
  `image-size`, `glob`, `minimatch`), each fixable only by an SDK major. 12
  already fixed `@xmldom/xmldom`. Check what SDK 58 leaves.
- `expo-doctor` on 56.0.24 reports one known issue: Hermes V1 memory
  regression, fixed in SDK 57 (`expo@57.0.9`+, RN 0.86.2+). It should go away
  in step 1.

If handoff 11 (app unit tests, jest-expo) is done by then, `jest-expo` is
tied to the SDK version: bump it with `npx expo install`.

## Steps (for each SDK)

1. In `mobile/`: `npx expo install expo@^57` (then `^58`), then
   `npx expo install --fix` so every Expo-managed package follows.
   **Use `npx expo install` for anything Expo manages**, never a plain
   `npm i <pkg>@latest`: Expo pins versions that work together.
2. `npx expo-doctor`; fix what it reports.
3. `npm run lint` (tsc + ESLint, zero warnings).
4. `npx expo export -p web`, then e2e (Chromium + mobile-chrome, CLAUDE.md
   resource rules). Re-render visual baselines in Docker
   (`npm run test:e2e:visual:update`) and **look at each diff**: an RNW
   change can hide a real layout bug.
5. **Native check, by the owner.** There are no native tests. Ask the owner
   to run the app on a device (Expo Go if the SDK is supported there, or a
   dev build) and try a game: the board drag (gesture handler), the
   submitted-words animation, login with secure-store. Write down what they
   checked in the commit message. If the owner can't test native right now,
   say so in this folder's README rather than claiming it works.
6. Update `mobile/AGENTS.md`: it points to
   `https://docs.expo.dev/versions/v56.0.0/`. Change it to the new SDK's
   docs URL.
7. Commit (`package.json`, `package-lock.json`, code fixes, baselines).

## Docs to update

- `mobile/AGENTS.md` (docs version, each SDK step).
- Memory note `rn-migration` mentions Expo gotchas. Update any that the new
  SDK made obsolete.
- `e2e/README.md` if the visual baseline workflow changed.
- This folder's README: remove the row for 16 and add a "Done and removed"
  note, then delete this file.

## Done when

- `expo@~58` and every Expo package aligned (`expo-doctor` clean).
- `npm run lint` zero warnings. Chromium e2e green. Visual baselines
  re-rendered and reviewed.
- Native checked by the owner, or its absence written down.
- Two commits (one per SDK). Push straight to `main`, but only when the
  owner asks.
