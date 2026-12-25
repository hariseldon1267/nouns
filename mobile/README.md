# Wordy — App (Expo / React Native)

The Wordy app for iOS, Android and web: **Expo SDK 58 + Expo Router + React Native Web**,
talking to `backend/`. The web build (`expo export`) is served by the backend itself in
production, same origin. The migration from the old Next.js frontend is finished (that
frontend is deleted); its plan is in `../docs/react-native-migration-handoff*.md`.

## Layout

- `src/app/`: Expo Router screens: lobby (`index`), `game`, `login`, `register`,
  `profile`, `admin/`.
- `src/api/client.ts`: the auth client. Access token in memory; refresh token in an httpOnly
  cookie on web, in secure-store on native; single-flight refresh (see CLAUDE.md,
  "Authentication").
- `src/auth/auth-context.tsx`: session start-up, login, register, guests (one-time, owned by
  the server).
- `src/net/`: the shared Socket.io connection (`SocketProvider`) and the online-users list.
- `src/lobby/`: invites and Find Match. `src/game/`: the game's state rules as a pure reducer
  (`game-state.ts`), the provider that feeds it socket events and keeps the side effects
  (`game-context.tsx`), board rules (`selection.ts`), board, pre-game, chat.
- Server payload types come from `@contracts/payloads` (type imports only; see CLAUDE.md,
  "Contract").

## Run

```bash
# 1. Start the backend (separate terminal), needs backend/.env with MONGODB_URI etc.
cd ../backend && npm run dev        # http://localhost:4000

# 2. Start the app
cd ../mobile
npm run web        # browser (fastest to iterate); same as `npm run dev:mobile-web` from the root
npm run ios        # iOS simulator
npm run android    # Android emulator
```

Test accounts (from `backend/seedUsers.ts`): `john@test.com` / `jane@test.com` with
`password123`, `test@test.com` with `test123`.

## Backend base URL

`src/config.ts` resolves it:

- Web production → the page's own origin (the backend serves the build)
- Web dev / iOS simulator → `http://localhost:4000`
- Android emulator → `http://10.0.2.2:4000`
- Override with `EXPO_PUBLIC_API_URL` (see `.env.example`): **required** for a physical
  device (use the dev machine's LAN IP) and for a native production build.

## Backend CORS

`backend/src/origins.ts` allows the Expo web dev server (`http://localhost:8081`) and
`FRONTEND_URL` when set, for both HTTP and Socket.io. Production web is same-origin, and
native apps send no `Origin`.

## Checks

```bash
npm run lint     # tsc + ESLint (eslint-config-expo, React Compiler rules), zero warnings; CI
npm test         # unit tests, see below; CI
```

The screens are tested end to end by the Playwright suite in `../e2e/` (through the web
build).

## Unit tests

```bash
npm test                 # all of them, ~1 s
npm run test:watch
npm run test:coverage    # with the coverage gate CI enforces
```

Jest with the `jest-expo` preset (`jest.config.js`). Tests sit next to the code they test,
in `src/**/__tests__/*.test.ts`. CI runs them in `.github/workflows/app-tests.yml`, with a
coverage table on the run page.

**What belongs here**: tricky logic e2e can't pin down well: the auth client's single-flight
refresh and its failure paths (`src/api/client.ts`), the board's selection and word rules
(`src/game/selection.ts`), what each server event, restore and tap does to the game
(`src/game/game-state.ts`, the reducer behind `GameProvider`: plain function calls, no
rendering), player mapping (`src/game/players.ts`).
**Not here**: screens and socket handlers (e2e covers them, plus visual snapshots), payload
shapes (type-checked against `@contracts/payloads`; import contract *types* only), component
tests of providers or screens (owner's decision: they mostly test mocks). When logic worth
testing is trapped in a component or hook, move it into a plain module first, as
`selection.ts` and `game-state.ts` were. A reducer returns the same object when an action
changes nothing, so tests can assert `toBe(state)`.

Coverage is measured only on the files in `collectCoverageFrom`, with a `coverageThreshold`
gate: add a file there when it gets tests, and add tests rather than lowering the gate.

Patterns:

- Import `describe`, `it`, `expect`, `jest` from `@jest/globals`. No global Jest types:
  `tsc` checks the tests with the app's own settings (TS 6, `types` defaults to `[]`).
- **Module state** (`client.ts` keeps the tokens and the in-flight refresh in module
  variables): load a fresh copy per test with `jest.resetModules()`, `jest.doMock(...)`, then
  `require(...)` (dynamic `import()` needs `--experimental-vm-modules` under jest-expo).
- **Storage**: mock `@/lib/storage` with an in-memory `Map`, never localStorage or
  secure-store. **Platform**: mock `react-native` as `{ Platform: { OS: "web" | "ios" } }` to
  run the web (cookie) and native (secure-store) paths. **HTTP**: replace `globalThis.fetch`
  with a `jest.fn()`; a deferred promise makes calls overlap (see the single-flight tests).

## Conventions

Repo Prettier style (no semicolons, no trailing commas, 2-space, 120 width) — see `.prettierrc`.
Path alias `@/*` → `src/*`.
