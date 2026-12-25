const { createDefaultPreset } = require("ts-jest");

// TS151002: ts-jest 29.4.15 warns that `module: node16` is only fully
// supported with isolatedModules. Turning that on would make ts-jest
// transpile-only and stop type-checking the tests (tsconfig excludes them, so
// ts-jest is their only type check). Tests compile to CommonJS either way.
// The tests' tsconfig adds the jest globals: the build config's `types` is
// just ["node"] (TypeScript 6 no longer loads every @types package).
const tsJestTransformCfg = createDefaultPreset({
  tsconfig: "<rootDir>/src/__tests__/tsconfig.json",
  diagnostics: { ignoreCodes: [151002] },
}).transform;

/** @type {import("jest").Config} **/
module.exports = {
  testEnvironment: "node",
  transform: {
    ...tsJestTransformCfg,
  },
  // helpers/ holds test doubles shared by the suites, not tests.
  testPathIgnorePatterns: ["/node_modules/", "/dist/", "/__tests__/helpers/"],
  // Count every app file, also those no test imports (they count as 0%).
  // One-off scripts (dbscript.ts, seedUsers.ts, migrations/, scripts/) aren't
  // app code and stay out.
  collectCoverageFrom: [
    "src/**/*.{ts,js}",
    "models/**/*.{ts,js}",
    "!src/__tests__/**",
    "!**/*.d.ts",
  ],
  // The CI gate, set a little below the unit run's numbers (`test:unit
  // --coverage`, 2026-12-25: 68.6 / 62.3 / 72.8 / 68.8). If it fails, add
  // tests; lower it only when tested code was deleted. The contract-only CI
  // step turns it off.
  coverageThreshold: {
    global: { statements: 67, branches: 60, functions: 71, lines: 67 },
  },
};
