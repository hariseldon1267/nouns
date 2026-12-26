// App unit tests: targeted tests for logic e2e can't reach well (see
// README.md, "Unit tests"). jest-expo maps the tsconfig paths (@/, @contracts/).
/** @type {import('jest').Config} */
module.exports = {
  preset: "jest-expo",
  testMatch: ["<rootDir>/src/**/__tests__/**/*.test.ts?(x)"],
  // Coverage is measured on the modules these tests are for, not the whole app:
  // screens and socket handlers are e2e's job, and counting them would make
  // the number meaningless. Add a file here when it gets unit tests.
  collectCoverageFrom: ["src/api/client.ts", "src/game/selection.ts", "src/game/game-state.ts", "src/game/players.ts", "src/game/turn-timer.ts", "src/game/chat.ts", "src/game/alphabet.ts", "src/lib/guestStorage.ts"],
  // Enforced by `npm run test:coverage` and CI (app-tests.yml). Add tests
  // rather than lowering it.
  coverageThreshold: {
    global: { statements: 95, branches: 90, functions: 95, lines: 95 }
  }
}
